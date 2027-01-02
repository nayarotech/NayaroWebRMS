/**
 * IRD compliance verification - drives the real HTTP API against a fake CBMS.
 *
 *   npx tsx scripts/verify-compliance.ts
 *
 * Covers: the B.S. date on invoices, credit notes (sales returns) and their
 * numbering and authority, CBMS sync of bills and returns (payload shape,
 * retries, duplicates, the void-issues-a-credit-note rule, no back-fill),
 * the sales register and its Excel export, the audit-trail export, and the
 * owner's data backup.
 */
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { CbmsSettingsDto, CreditNoteDto, InvoiceDto, OrderDto, SalesRegisterResponse } from '@nayaro/shared';

import { createLogger } from '../src/utils/logger';
import { startNayaroServer, stopNayaroServer, type NayaroServerHandle } from '../src/server';
import { hashPassword } from '../src/modules/auth/password';
import { verifyTenantBackup } from '../src/modules/compliance/backup.service';
import { buildXlsx } from '../src/utils/xlsx';
import { createTestDatabase } from './testDatabase';

const PORT = 4341;
const CBMS_PORT = 4342;

let pass = 0;
let fail = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  if (ok) pass += 1;
  else fail += 1;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : `  -> ${String(detail)}`}`);
}

interface Res {
  readonly status: number;
  readonly body: unknown;
  readonly raw: Buffer;
  readonly type: string;
}

function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<Res> {
  return new Promise((res, rej) => {
    const payload = opts.body === undefined ? null : JSON.stringify(opts.body);
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        agent: false,
        headers: {
          ...(payload === null ? {} : { 'Content-Type': 'application/json' }),
          ...(opts.token === undefined ? {} : { Authorization: `Bearer ${opts.token}` }),
        },
      },
      (r) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => {
          const raw = Buffer.concat(chunks);
          let body: unknown;
          try {
            body = raw.length > 0 ? (JSON.parse(raw.toString('utf8')) as unknown) : null;
          } catch {
            body = null;
          }
          res({ status: r.statusCode ?? 0, body, raw, type: String(r.headers['content-type'] ?? '') });
        });
      },
    );
    req.on('error', rej);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

// ----------------------------------------------------------------- fake CBMS
interface Received {
  readonly path: string;
  readonly body: Record<string, unknown>;
}
const received: Received[] = [];
let cbmsReply = '200';
function startFakeCbms(): Promise<Server> {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString('utf8')));
    req.on('end', () => {
      received.push({ path: req.url ?? '', body: JSON.parse(raw) as Record<string, unknown> });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(cbmsReply);
    });
  });
  return new Promise((ok) => server.listen(CBMS_PORT, '127.0.0.1', () => ok(server)));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(predicate: () => boolean | Promise<boolean>, ms = 4000): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await predicate()) return true;
    await sleep(50);
  }
  return false;
}

const errorCode = (body: unknown): string | undefined => (body as { error?: { code?: string } } | null)?.error?.code;
const orderOf = (body: unknown): OrderDto => (body as { order: OrderDto }).order;
const invoiceOf = (body: unknown): InvoiceDto => (body as { invoice: InvoiceDto }).invoice;
const noteOf = (body: unknown): CreditNoteDto => (body as { creditNote: CreditNoteDto }).creditNote;
const cbmsOf = (body: unknown): CbmsSettingsDto => (body as { cbms: CbmsSettingsDto }).cbms;

async function main(): Promise<void> {
  const fake = await startFakeCbms();
  const databaseUrl = await createTestDatabase();
  const handle: NayaroServerHandle = await startNayaroServer({
    allowDirectRegistration: true,
    port: PORT,
    databaseUrl,
    cbmsBaseUrl: `http://127.0.0.1:${String(CBMS_PORT)}`,
    cbmsSecretKey: 'verify-compliance-secret-key-0123456789',
    logger: createLogger({ scope: 'verify-compliance', silent: true }),
  });
  const { prisma } = handle;

  try {
    console.log('[setup]');
    await call('POST', '/tenants/register', {
      body: {
        restaurant: { slug: 'verify-restaurant', name: 'Himali Bhansa Ghar' },
        owner: { name: 'Rajan Shrestha', username: 'rajan.s', password: 'correct-horse-battery' },
      },
    });
    const restaurant = await prisma.restaurant.findFirstOrThrow();
    for (const [name, username, role] of [
      ['Sita Karki', 'sita.k', 'MANAGER'],
      ['Bikash Tamang', 'bikash.t', 'CASHIER'],
    ] as const) {
      await prisma.staff.create({
        data: { restaurantId: restaurant.id, name, username, passwordHash: await hashPassword('staff1234'), role },
      });
    }
    const tokenFor = async (u: string, p: string): Promise<string> =>
      ((await call('POST', '/auth/login', { body: { workspace: 'verify-restaurant', username: u, password: p } })).body as {
        token: string;
      }).token;
    const owner = await tokenFor('rajan.s', 'correct-horse-battery');
    const manager = await tokenFor('sita.k', 'staff1234');
    const cashier = await tokenFor('bikash.t', 'staff1234');

    const area = await prisma.restaurantArea.create({ data: { restaurantId: restaurant.id, name: 'Ground Floor' } });
    const category = await prisma.menuCategory.create({ data: { restaurantId: restaurant.id, name: 'Momo' } });
    const momo = await prisma.menuItem.create({
      data: { restaurantId: restaurant.id, categoryId: category.id, name: 'Chicken Momo', pricePaisa: 22000 },
    });

    let seq = 0;
    const billed = async (quantity: number, buyer: { buyerName?: string; buyerPan?: string } = {}) => {
      seq += 1;
      const table = await prisma.restaurantTable.create({
        data: { restaurantId: restaurant.id, areaId: area.id, name: `Table ${String(seq)}` },
      });
      let order = orderOf(
        (
          await call('POST', '/orders/items', {
            token: cashier,
            body: { target: { kind: 'TABLE', tableId: table.id }, menuItemId: momo.id, quantity },
          })
        ).body,
      );
      order = orderOf(
        (await call('POST', `/orders/${order.id}/send-kot`, { token: cashier, body: { expectedVersion: order.version } })).body,
      );
      const r = await call('POST', `/orders/${order.id}/invoice`, {
        token: cashier,
        body: { expectedVersion: order.version, ...buyer },
      });
      const invoice = invoiceOf(r.body);
      const fresh = await prisma.order.findFirstOrThrow({ where: { id: order.id } });
      return { invoice, version: fresh.version };
    };
    const pay = async (b: { invoice: InvoiceDto; version: number }): Promise<void> => {
      await call('POST', `/invoices/${b.invoice.id}/payments`, {
        token: cashier,
        body: { expectedOrderVersion: b.version, method: 'CASH', amountPaisa: b.invoice.grandTotalPaisa },
      });
    };
    check('fixtures created', true);

    // --------------------------------------------------------------- B.S. date
    console.log('\n[bs-date] invoices carry the Nepali date');
    const first = await billed(1, { buyerName: 'Anjali Rai', buyerPan: '123456789' });
    check('issuedDateBs is YYYY.MM.DD', /^\d{4}\.\d{2}\.\d{2}$/.test(first.invoice.issuedDateBs ?? ''), first.invoice.issuedDateBs);
    check('documentNumber is the plain number', first.invoice.documentNumber === String(first.invoice.invoiceNumber));
    check('no credit note yet', first.invoice.creditNote === null);

    // ------------------------------------------------------------ credit notes
    console.log('\n[credit-notes] sales returns');
    let r = await call('POST', `/invoices/${first.invoice.id}/credit-notes`, { token: owner, body: { reason: 'Guest returned the order' } });
    check('unpaid bill -> 409 INVOICE_NOT_SETTLED', errorCode(r.body) === 'INVOICE_NOT_SETTLED', errorCode(r.body));
    await pay(first);
    r = await call('POST', `/invoices/${first.invoice.id}/credit-notes`, { token: cashier, body: { reason: 'Guest returned the order' } });
    check('cashier -> 403', r.status === 403, r.status);
    r = await call('POST', `/invoices/${first.invoice.id}/credit-notes`, { token: owner, body: { reason: '' } });
    check('empty reason -> 400', r.status === 400, r.status);
    r = await call('POST', `/invoices/${first.invoice.id}/credit-notes`, { token: manager, body: { reason: 'Guest returned the order' } });
    check('manager -> 201', r.status === 201, r.status);
    const cn1 = noteOf(r.body);
    check('numbered CN-1', cn1.documentNumber === 'CN-1', cn1.documentNumber);
    check('refers to the invoice', cn1.invoice.id === first.invoice.id);
    check('total equals the invoice', cn1.grandTotalPaisa === first.invoice.grandTotalPaisa);
    check('carries the buyer PAN', cn1.buyer.pan === '123456789');
    check('has the invoice lines', cn1.lines.length === 1 && cn1.lines[0]?.quantity === 1);
    check('has a B.S. date', /^\d{4}\.\d{2}\.\d{2}$/.test(cn1.issuedDateBs ?? ''));
    r = await call('POST', `/invoices/${first.invoice.id}/credit-notes`, { token: owner, body: { reason: 'Again' } });
    check('second return -> 409 CREDIT_NOTE_EXISTS', errorCode(r.body) === 'CREDIT_NOTE_EXISTS', errorCode(r.body));
    const billing = await call('GET', `/orders/${first.invoice.orderId}/billing`, { token: cashier });
    const withNote = (billing.body as { invoice: InvoiceDto | null }).invoice;
    check('invoice shows its credit note', withNote?.creditNote?.documentNumber === 'CN-1', withNote?.creditNote?.documentNumber);
    check(
      'audit records CREDIT_NOTE_ISSUED',
      (await prisma.auditLog.count({ where: { restaurantId: restaurant.id, action: 'CREDIT_NOTE_ISSUED' } })) === 1,
    );
    r = await call('GET', '/credit-notes', { token: cashier });
    check('cashier can list credit notes', r.status === 200 && (r.body as { creditNotes: unknown[] }).creditNotes.length === 1);
    await sleep(300);
    check('CBMS off -> nothing sent', received.length === 0, received.length);

    // ------------------------------------------------------------------- CBMS
    console.log('\n[cbms] settings');
    r = await call('PUT', '/compliance/cbms', { token: manager, body: { enabled: true, environment: 'TEST' } });
    check('manager cannot connect CBMS -> 403', r.status === 403, r.status);
    r = await call('PUT', '/compliance/cbms', {
      token: owner,
      body: { enabled: true, environment: 'LIVE', username: 'x', password: 'y', sellerPan: '123456789' },
    });
    check('LIVE without platform activation -> 409', errorCode(r.body) === 'CBMS_LIVE_NOT_ACTIVATED', errorCode(r.body));
    r = await call('PUT', '/compliance/cbms', { token: owner, body: { enabled: true, environment: 'TEST' } });
    let settings = cbmsOf(r.body);
    check('TEST switched on', r.status === 200 && settings.enabled && settings.environment === 'TEST');
    check('uses the IRD test account', settings.username === 'Test_CBMS' && settings.sellerPan === '999999999');
    check('secret key reported configured', settings.secretConfigured);
    check('no password sent to the client', !JSON.stringify(r.body).includes('test@321'));

    console.log('\n[cbms] a new bill is posted');
    const second = await billed(2, { buyerName: 'Dipak KC', buyerPan: '987654321' });
    check('bill reached CBMS', await waitFor(() => received.some((x) => x.path === '/api/bill')));
    const bill = received.find((x) => x.path === '/api/bill')?.body ?? {};
    check('seller_pan is the test PAN', bill['seller_pan'] === '999999999');
    check('credentials are the test account', bill['username'] === 'Test_CBMS' && bill['password'] === 'test@321');
    check('fiscal_year like 2083.084', /^\d{4}\.\d{3}$/.test(String(bill['fiscal_year'])), bill['fiscal_year']);
    check('invoice_number matches', bill['invoice_number'] === second.invoice.documentNumber, bill['invoice_number']);
    check('invoice_date is B.S.', bill['invoice_date'] === second.invoice.issuedDateBs, bill['invoice_date']);
    check('buyer carried', bill['buyer_pan'] === '987654321' && bill['buyer_name'] === 'Dipak KC');
    check('total_sales in rupees', bill['total_sales'] === second.invoice.grandTotalPaisa / 100, bill['total_sales']);
    check(
      'taxable + vat + exempt add up (VAT off -> all exempt)',
      Number(bill['taxable_sales_vat']) === 0 && Number(bill['vat']) === 0 && Number(bill['tax_exempted_sales']) === 440,
      `${String(bill['taxable_sales_vat'])}/${String(bill['vat'])}/${String(bill['tax_exempted_sales'])}`,
    );
    check('isrealtime true', bill['isrealtime'] === true);
    check('datetimeClient present', typeof bill['datetimeClient'] === 'string');
    check(
      'invoice marked synced',
      await waitFor(async () => (await prisma.invoice.findUniqueOrThrow({ where: { id: second.invoice.id } })).cbmsSyncedAt !== null),
    );
    check('older bills are not back-filled', !received.some((x) => x.body['invoice_number'] === first.invoice.documentNumber));

    console.log('\n[cbms] a credit note is posted as a bill return');
    await pay(second);
    r = await call('POST', `/invoices/${second.invoice.id}/credit-notes`, { token: owner, body: { reason: 'Wrong dish served' } });
    const cn2 = noteOf(r.body);
    check('numbered CN-2', cn2.documentNumber === 'CN-2', cn2.documentNumber);
    check('return reached CBMS', await waitFor(() => received.some((x) => x.path === '/api/billreturn')));
    const ret = received.find((x) => x.path === '/api/billreturn')?.body ?? {};
    check('ref_invoice_number is the bill', ret['ref_invoice_number'] === second.invoice.documentNumber);
    check('credit_note_number CN-2', ret['credit_note_number'] === 'CN-2');
    check('reason_for_return carried', ret['reason_for_return'] === 'Wrong dish served');
    check('credit_note_date is B.S.', /^\d{4}\.\d{2}\.\d{2}$/.test(String(ret['credit_note_date'])));
    check(
      'credit note marked synced',
      await waitFor(async () => (await prisma.creditNote.findUniqueOrThrow({ where: { id: cn2.id } })).cbmsSyncedAt !== null),
    );

    console.log('\n[cbms] voiding a connected bill issues a credit note');
    const third = await billed(1);
    await waitFor(() => received.some((x) => x.body['invoice_number'] === third.invoice.documentNumber));
    r = await call('POST', `/invoices/${third.invoice.id}/void`, { token: owner, body: { reason: 'Billed to the wrong table' } });
    const voided = invoiceOf(r.body);
    check('void succeeds', r.status === 200 && voided.status === 'VOID', r.status);
    check('void issued CN-3', voided.creditNote?.documentNumber === 'CN-3', voided.creditNote?.documentNumber);
    check('reason says cancelled', voided.creditNote?.reason.startsWith('Bill cancelled:') === true);
    check(
      'its return reached CBMS',
      await waitFor(() => received.some((x) => x.path === '/api/billreturn' && x.body['credit_note_number'] === 'CN-3')),
    );

    console.log('\n[cbms] failures are kept and retried');
    cbmsReply = '100';
    const fourth = await billed(1);
    check(
      'rejected bill records the error',
      await waitFor(async () => {
        const row = await prisma.invoice.findUniqueOrThrow({ where: { id: fourth.invoice.id } });
        return row.cbmsLastError !== null && row.cbmsSyncedAt === null;
      }),
    );
    r = await call('GET', '/compliance/cbms', { token: owner });
    settings = cbmsOf(r.body);
    check('queue shows 1 pending', settings.queue.pendingInvoices === 1, settings.queue.pendingInvoices);
    check('last error shown', (settings.queue.lastError ?? '').startsWith('100'), settings.queue.lastError);
    cbmsReply = '200';
    r = await call('POST', '/compliance/cbms/sync', { token: manager });
    check('sync now -> 1 synced', (r.body as { result: { synced: number } }).result.synced === 1, JSON.stringify(r.body));
    check('queue empty', cbmsOf(r.body).queue.pendingInvoices === 0);

    console.log('\n[cbms] a duplicate (101) counts as delivered');
    cbmsReply = '101';
    const fifth = await billed(1);
    check(
      '101 -> synced',
      await waitFor(async () => (await prisma.invoice.findUniqueOrThrow({ where: { id: fifth.invoice.id } })).cbmsSyncedAt !== null),
    );
    cbmsReply = '200';

    console.log('\n[cbms] switched off');
    await call('PUT', '/compliance/cbms', { token: owner, body: { enabled: false, environment: 'TEST' } });
    const before = received.length;
    await billed(1);
    await sleep(400);
    check('nothing sent when off', received.length === before, received.length - before);

    // -------------------------------------------------------- sales register
    console.log('\n[register] the materialized view');
    const today = first.invoice.businessDate;
    r = await call('GET', `/reports/sales-register?from=${today}&to=${today}`, { token: cashier });
    check('cashier -> 403', r.status === 403, r.status);
    r = await call('GET', `/reports/sales-register?from=${today}&to=${today}`, { token: manager });
    const reg = r.body as SalesRegisterResponse;
    check('manager -> 200', r.status === 200, r.status);
    check('6 bills + 3 returns', reg.rows.filter((x) => x.kind === 'INVOICE').length === 6 && reg.totals.returns === 3,
      `${String(reg.rows.length)}`);
    check('voided bill listed inactive', reg.rows.some((x) => x.id === third.invoice.id && !x.isActive));
    check('return names its bill', reg.rows.some((x) => x.kind === 'CREDIT_NOTE' && x.refBillNo === second.invoice.documentNumber));
    check('sync state per row', reg.rows.find((x) => x.id === second.invoice.id)?.syncWithIrd === true && reg.rows.find((x) => x.id === first.invoice.id)?.syncExpected === false &&
      reg.rows.find((x) => x.id === first.invoice.id)?.syncWithIrd === false);
    check('first bill shows PAN and payment', reg.rows.find((x) => x.id === first.invoice.id)?.customerPan === '123456789' &&
      reg.rows.find((x) => x.id === first.invoice.id)?.paymentMethod === 'CASH');
    check('entered by is named', reg.rows.every((x) => x.enteredBy.length > 0));
    r = await call('GET', `/reports/sales-register/export?from=${today}&to=${today}`, { token: owner });
    check('export is an xlsx', r.status === 200 && r.type.includes('spreadsheetml') && r.raw.subarray(0, 2).toString() === 'PK', r.type);
    check('export holds three sheets', r.raw.includes(Buffer.from('xl/worksheets/sheet3.xml')));
    check('export lists a bill number', r.raw.includes(Buffer.from(`>${second.invoice.documentNumber}<`)));
    r = await call('GET', '/reports/sales-register?from=2026-01-01&to=2027-12-31', { token: owner });
    check('more than a year -> 400', r.status === 400, r.status);

    // ------------------------------------------------------------ audit export
    console.log('\n[audit] audit trail export');
    r = await call('GET', `/audit-log/export?from=${today}&to=${today}`, { token: manager });
    check('manager -> 403', r.status === 403, r.status);
    r = await call('GET', `/audit-log/export?from=${today}&to=${today}`, { token: owner });
    check('owner gets an xlsx', r.status === 200 && r.raw.subarray(0, 2).toString() === 'PK', r.status);
    check('export contains the credit note entry', r.raw.includes(Buffer.from('CREDIT_NOTE_ISSUED')));

    // ----------------------------------------------------------------- backup
    console.log('\n[backup] owner data backup');
    r = await call('GET', '/compliance/backup', { token: manager });
    check('manager -> 403', r.status === 403, r.status);
    r = await call('GET', '/compliance/backup', { token: owner });
    const backup = JSON.parse(r.raw.toString('utf8')) as { format: string; counts: Record<string, number>; data: Record<string, unknown> };
    check('owner -> 200 json', r.status === 200 && backup.format === 'nayaro-rms-backup');
    check('contains every invoice', backup.counts['invoice'] === 6, backup.counts['invoice']);
    check('contains credit notes and lines', backup.counts['creditNote'] === 3 && (backup.counts['invoiceLine'] ?? 0) === 6);
    check('no password hashes', !r.raw.includes(Buffer.from('passwordHash')));
    check('no sessions', !('session' in backup.data));
    check('checksum verifies', verifyTenantBackup(backup).valid);
    (backup.data['invoice'] as { grandTotalPaisa: number }[])[0]!.grandTotalPaisa = 1;
    check('tampering is detected', !verifyTenantBackup(backup).valid);
    check(
      'backup download is audited',
      (await prisma.auditLog.count({ where: { restaurantId: restaurant.id, action: 'BACKUP_DOWNLOADED' } })) === 1,
    );

    // ---------------------------------------------------------------- xlsx unit
    console.log('\n[xlsx] writer');
    const book = buildXlsx([{ name: 'A/B:C', header: ['x'], rows: [['<&>'], [1.5], [true], [null]] }]);
    check('zip signature', book.subarray(0, 4).readUInt32LE(0) === 0x04034b50);
    check('escapes markup', book.includes(Buffer.from('&lt;&amp;&gt;')));
    check('sheet name cleaned', book.includes(Buffer.from('name="A B C"')));
  } finally {
    await stopNayaroServer(handle);
    await new Promise((ok) => fake.close(() => ok(null)));
  }

  console.log(`\n${String(pass)} passed, ${String(fail)} failed`);
  if (fail > 0) process.exitCode = 1;
}

await main();
