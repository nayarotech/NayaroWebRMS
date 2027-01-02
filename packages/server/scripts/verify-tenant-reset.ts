/** Tenant reset isolation, backup-reference and rollback checks on a disposable database. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyPendingMigrations, createPrismaClient } from '@nayaro/database';
import { registerTenant } from '../src/modules/tenant/tenant.service';
import { resetTenantData } from './reset-tenant-data';
import { createTestDatabase } from './testDatabase';

const root = mkdtempSync(join(tmpdir(), 'nayaro-tenant-reset-'));
const databaseUrl = await createTestDatabase();
await applyPendingMigrations({ databaseUrl });
const prisma = createPrismaClient({ databaseUrl });
const backupPath = 'before-reset-test.sql';
const businessDate = '2026-11-02';

async function fixture(slug: string) {
  const { restaurantId, ownerStaffId: staffId } = await registerTenant(prisma, {
    restaurant: { slug, name: slug },
    owner: { name: 'Owner', username: 'owner', password: 'Reset-test-password' },
  });
  const area = await prisma.restaurantArea.create({ data: { restaurantId, name: 'Main' } });
  const table = await prisma.restaurantTable.create({
    data: { restaurantId, areaId: area.id, name: 'T1' },
  });
  const category = await prisma.menuCategory.create({ data: { restaurantId, name: 'Food' } });
  const item = await prisma.menuItem.create({
    data: { restaurantId, categoryId: category.id, name: 'Momo', pricePaisa: 10000 },
  });
  const ingredient = await prisma.ingredient.create({
    data: { restaurantId, name: 'Flour', unit: 'g', onHandMilli: 1000 },
  });
  await prisma.recipeIngredient.create({
    data: { menuItemId: item.id, ingredientId: ingredient.id, quantityMilli: 100 },
  });
  const customer = await prisma.customer.create({ data: { restaurantId, name: 'Customer' } });
  const order = await prisma.order.create({
    data: {
      restaurantId,
      orderNumber: 1,
      type: 'DINE_IN',
      tableId: table.id,
      openedByStaffId: staffId,
      businessDate,
      loyaltyCustomerId: customer.id,
    },
  });
  const line = await prisma.orderItem.create({
    data: {
      orderId: order.id,
      menuItemId: item.id,
      nameSnapshot: item.name,
      unitPricePaisa: 10000,
      quantity: 1,
    },
  });
  await prisma.orderItemCancellation.create({
    data: { orderItemId: line.id, quantity: 1, reason: 'Test', cancelledByStaffId: staffId },
  });
  const kot = await prisma.kot.create({
    data: { restaurantId, orderId: order.id, kotNumber: 1, createdByStaffId: staffId },
  });
  await prisma.kotItem.create({ data: { kotId: kot.id, orderItemId: line.id, quantity: 1 } });
  const invoice = await prisma.invoice.create({
    data: {
      restaurantId,
      orderId: order.id,
      invoiceNumber: 1,
      fiscalYearStartBsYear: 2083,
      issuedByStaffId: staffId,
      businessDate,
      subtotalPaisa: 10000,
      grandTotalPaisa: 10000,
    },
  });
  const invoiceLine = await prisma.invoiceLine.create({
    data: {
      invoiceId: invoice.id,
      orderItemId: line.id,
      lineNumber: 1,
      description: item.name,
      quantity: 1,
      unitPricePaisa: 10000,
      lineTotalPaisa: 10000,
    },
  });
  await prisma.invoicePrint.create({
    data: { invoiceId: invoice.id, copySequence: 1, printedByStaffId: staffId },
  });
  const payment = await prisma.payment.create({
    data: {
      restaurantId,
      orderId: order.id,
      invoiceId: invoice.id,
      method: 'CREDIT',
      amountPaisa: 10000,
      customerId: customer.id,
      receivedByStaffId: staffId,
    },
  });
  await prisma.paymentItemAllocation.create({
    data: { paymentId: payment.id, invoiceLineId: invoiceLine.id, quantity: 1, amountPaisa: 10000 },
  });
  const shift = await prisma.shift.create({
    data: { restaurantId, businessDate, openedByStaffId: staffId, openingFloatPaisa: 0 },
  });
  const cash = await prisma.cashMovement.create({
    data: {
      restaurantId,
      shiftId: shift.id,
      type: 'PAY_OUT',
      amountPaisa: 100,
      reason: 'Test',
      staffId,
    },
  });
  await prisma.paymentRefund.create({
    data: {
      restaurantId,
      paymentId: payment.id,
      customerId: customer.id,
      amountPaisa: 100,
      method: 'CASH',
      reason: 'Test',
      businessDate,
      staffId,
      cashMovementId: cash.id,
    },
  });
  await prisma.creditRepayment.create({
    data: {
      restaurantId,
      customerId: customer.id,
      amountPaisa: 100,
      method: 'CASH',
      businessDate,
      receivedByStaffId: staffId,
    },
  });
  await prisma.loyaltyEntry.create({
    data: {
      restaurantId,
      customerId: customer.id,
      invoiceId: invoice.id,
      staffId,
      key: slug,
      kind: 'EARN',
      deltaPoints: 1,
    },
  });
  const expense = await prisma.expense.create({
    data: {
      restaurantId,
      staffId,
      amountPaisa: 100,
      method: 'CASH',
      category: 'PAYROLL',
      note: 'Test',
      businessDate,
    },
  });
  await prisma.stockMovement.create({
    data: {
      restaurantId,
      ingredientId: ingredient.id,
      staffId,
      kind: 'PURCHASE',
      deltaMilli: 1000,
      balanceAfterMilli: 1000,
      reason: 'Test',
      businessDate,
      expenseId: expense.id,
      kotId: kot.id,
    },
  });
  await prisma.payrollProfile.create({
    data: { restaurantId, staffId, monthlySalaryPaisa: 100, updatedByStaffId: staffId },
  });
  const payroll = await prisma.payrollRecord.create({
    data: {
      restaurantId,
      staffId,
      staffNameSnapshot: 'Owner',
      month: '2026-11',
      baseSalaryPaisa: 100,
      createdByStaffId: staffId,
      updatedByStaffId: staffId,
    },
  });
  await prisma.payrollPayment.create({
    data: {
      restaurantId,
      payrollRecordId: payroll.id,
      paidByStaffId: staffId,
      kind: 'SALARY',
      amountPaisa: 100,
      method: 'CASH',
      note: 'Test',
      businessDate,
      expenseId: expense.id,
    },
  });
  await prisma.payrollAudit.create({
    data: {
      restaurantId,
      payrollRecordId: payroll.id,
      staffId,
      kind: 'CREATE',
      afterJson: '{}',
      note: 'Test',
    },
  });
  await prisma.requestReceipt.create({
    data: { restaurantId, staffId, key: 'test', requestHash: 'test', responseJson: '{}' },
  });
  await prisma.session.create({
    data: { restaurantId, staffId, tokenHash: slug, expiresAt: new Date('2027-01-01') },
  });
  await prisma.auditLog.create({
    data: { restaurantId, staffId, action: 'TEST', summary: 'Preserve this log' },
  });
  await prisma.restaurantCounter.updateMany({ where: { restaurantId }, data: { nextValue: 2 } });
  return restaurantId;
}

// Snapshot every application table to catch accidental changes outside the target.
async function snapshot(client = prisma) {
  const tables = await client.$queryRaw<
    { name: string }[]
  >`SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema() AND tablename NOT LIKE '\_prisma\_%' ORDER BY tablename`;
  const result: Record<string, Record<string, unknown>[]> = {};
  for (const { name } of tables) {
    const rows: Record<string, unknown>[] = await client.$queryRawUnsafe(`SELECT * FROM "${name}"`);
    // Postgres has no rowid: order by full content so snapshots compare stably.
    result[name] = rows
      .map((row) => ({ row, key: JSON.stringify(row) }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ row }) => row);
  }
  return result;
}

try {
  const target = await fixture('reset-me');
  await fixture('keep-me');
  const before = await snapshot();
  const targetIds = new Set(
    Object.values(before)
      .flat()
      .filter((row) => row['restaurantId'] === target)
      .map((row) => row['id'])
      .filter((id): id is string => typeof id === 'string'),
  );
  // Order children do not have restaurantId; identify them from their parents.
  for (const row of before['OrderItem']!) {
    if (targetIds.has(String(row['orderId']))) targetIds.add(String(row['id']));
  }

  // The real npm entrypoint must forward flags and default to a read-only preview.
  const cli = fileURLToPath(new URL('../../../package.json', import.meta.url));
  const preview = spawnSync('npm', ['run', 'tenant', '--', 'reset-data', 'reset-me'], {
    cwd: join(cli, '..'),
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.match(preview.stdout, /Preview only/);
  assert.deepEqual(await snapshot(), before);

  await assert.rejects(resetTenantData(prisma, 'missing', backupPath));
  await assert.rejects(resetTenantData(prisma, 'reset-me', '  '));
  assert.deepEqual(await snapshot(), before, 'a reset without a named backup must change nothing');

  // Force a late failure to prove every earlier deletion rolls back.
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION fail_reset() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       IF NEW.action = 'TENANT_DATA_RESET' THEN RAISE EXCEPTION 'test rollback'; END IF;
       RETURN NEW;
     END $$`,
  );
  await prisma.$executeRawUnsafe(
    'CREATE TRIGGER fail_reset BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_reset()',
  );
  await assert.rejects(resetTenantData(prisma, 'reset-me', backupPath));
  assert.deepEqual(await snapshot(), before, 'late reset failure must roll back all data');
  await prisma.$executeRawUnsafe('DROP TRIGGER fail_reset ON "AuditLog"');
  await prisma.$executeRawUnsafe('DROP FUNCTION fail_reset()');

  const executed = spawnSync(
    'npm',
    ['run', 'tenant', '--', 'reset-data', 'reset-me', '--execute', '--backup', 'cli-backup.sql'],
    {
      cwd: join(cli, '..'),
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: databaseUrl },
    },
  );
  assert.equal(executed.status, 0, executed.stdout + executed.stderr);
  assert.match(executed.stdout, /Reset complete/);
  const resetLog = await prisma.auditLog.findFirstOrThrow({
    where: { action: 'TENANT_DATA_RESET' },
    orderBy: { createdAt: 'desc' },
  });
  assert.match(String(resetLog.metadata), /cli-backup\.sql/, 'the named backup is kept in the audit log');

  const after = await snapshot();
  const kept = new Set([
    'Restaurant',
    'Staff',
    'RestaurantSettings',
    'RestaurantArea',
    'RestaurantTable',
    'MenuCategory',
    'MenuItem',
    'RecipeIngredient',
    'PayrollProfile',
    'Offer',
    'MenuAvailabilityChange',
    'RecipeChange',
    'GuestSettings',
    // The commercial account is not service data: a data reset never
    // restarts a trial, forgets a payment or drops an operator's grant.
    'Subscription',
    'SubscriptionEvent',
    'SubscriptionPayment',
    'EntitlementOverride',
    'FeatureUsage',
    'TrialNotice',
    'ComplianceActivation',
    'CbmsSettings',
  ]);
  for (const [name, rows] of Object.entries(after)) {
    if (kept.has(name)) {
      assert.deepEqual(rows, before[name], `${name} configuration preserved`);
    } else if (!['Ingredient', 'RestaurantCounter', 'AuditLog'].includes(name)) {
      assert.deepEqual(
        rows,
        before[name]!.filter(
          (row) =>
            row['restaurantId'] !== target &&
            !Object.entries(row).some(
              ([key, value]) => key.endsWith('Id') && targetIds.has(String(value)),
            ),
        ),
        `${name}: only the other tenant's history remains`,
      );
    } else {
      assert.deepEqual(
        rows.filter((row) => row['restaurantId'] !== target),
        before[name]!.filter((row) => row['restaurantId'] !== target),
        `${name}: other tenant unchanged`,
      );
    }
  }
  assert.equal(
    await prisma.ingredient.count({ where: { restaurantId: target, onHandMilli: 0 } }),
    1,
  );
  assert.equal(
    await prisma.restaurantCounter.count({ where: { restaurantId: target, nextValue: 1 } }),
    2,
  );
  assert.equal(await prisma.auditLog.count({ where: { restaurantId: target } }), 2);
  await resetTenantData(prisma, 'reset-me', backupPath);
  assert.equal(
    await prisma.order.count({ where: { restaurantId: target } }),
    0,
    'repeat reset succeeds',
  );
  console.log(
    'PASS tenant reset: preview, backup, rollback, preserved configuration and isolation.',
  );
} finally {
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
}
