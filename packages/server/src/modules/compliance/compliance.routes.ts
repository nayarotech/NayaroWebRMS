import { Router, type Request, type Response } from 'express';
import type { NayaroPrismaClient } from '@nayaro/database';
import { ApiError } from '../../utils/apiError';
import { requireAuthContext, requireRole } from '../../middleware/authentication';
import type { Logger } from '../../utils/logger';
import { auditFromRequest, auditLogXlsx } from '../audit/audit.service';
import { buildTenantBackup } from './backup.service';
import {
  getCbmsSettings,
  saveCbmsSettings,
  sweepCbms,
  syncCreditNoteSoon,
  type CbmsRuntime,
} from './cbms.service';
import { getCreditNote, issueCreditNote, listCreditNotes } from './creditNotes.service';
import { getSalesRegister, salesRegisterXlsx } from './salesRegister.service';

export interface ComplianceRouterDeps {
  readonly prisma: NayaroPrismaClient;
  readonly logger: Logger;
  readonly cbms: CbmsRuntime;
}

/**
 * IRD compliance: credit notes, the sales register and audit-trail exports,
 * the CBMS connection, and data backup.
 *
 * Authority follows the rest of the API. Issuing a credit note reverses a
 * sale, so it is a correction: owners and managers. The registers are
 * reports: owners and managers. Connecting to IRD with the taxpayer's own
 * login, and taking a full copy of the data, are the owner's alone.
 */
const CAN_CORRECT = ['OWNER', 'MANAGER'] as const;
const CAN_BILL = ['OWNER', 'MANAGER', 'CASHIER'] as const;

export function createComplianceRouter(deps: ComplianceRouterDeps): Router {
  const router = Router();

  router.post('/invoices/:invoiceId/credit-notes', requireRole(...CAN_CORRECT), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const creditNote = await issueCreditNote(
      deps.prisma,
      staff.restaurantId,
      staff.id,
      pathParam(req, 'invoiceId'),
      req.body,
    );
    await auditFromRequest(
      deps.prisma,
      req,
      {
        action: 'CREDIT_NOTE_ISSUED',
        summary: `Credit note ${creditNote.documentNumber} issued for invoice #${creditNote.invoice.documentNumber}: ${creditNote.reason}`,
        entityType: 'CreditNote',
        entityId: creditNote.id,
        metadata: { invoiceId: creditNote.invoice.id, totalPaisa: creditNote.grandTotalPaisa },
      },
      deps.logger,
    );
    syncCreditNoteSoon(deps.prisma, deps.cbms, creditNote.id);
    res.status(201).json({ creditNote });
  });

  router.get('/credit-notes', requireRole(...CAN_BILL), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await listCreditNotes(deps.prisma, staff.restaurantId, req.query));
  });

  router.get('/credit-notes/:creditNoteId', requireRole(...CAN_BILL), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json({
      creditNote: await getCreditNote(deps.prisma, staff.restaurantId, pathParam(req, 'creditNoteId')),
    });
  });

  router.get('/reports/sales-register', requireRole(...CAN_CORRECT), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await getSalesRegister(deps.prisma, staff.restaurantId, req.query));
  });

  router.get('/reports/sales-register/export', requireRole(...CAN_CORRECT), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const file = await salesRegisterXlsx(deps.prisma, staff.restaurantId, req.query);
    await auditFromRequest(
      deps.prisma,
      req,
      { action: 'DATA_EXPORTED', summary: `Exported the sales register (${file.filename})` },
      deps.logger,
    );
    sendFile(res, file.filename, XLSX_TYPE, file.body);
  });

  router.get('/audit-log/export', requireRole('OWNER'), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const file = await auditLogXlsx(deps.prisma, staff.restaurantId, req.query);
    await auditFromRequest(
      deps.prisma,
      req,
      { action: 'DATA_EXPORTED', summary: `Exported the audit trail (${file.filename})` },
      deps.logger,
    );
    sendFile(res, file.filename, XLSX_TYPE, file.body);
  });

  router.get('/compliance/cbms', requireRole(...CAN_CORRECT), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json({ cbms: await getCbmsSettings(deps.prisma, deps.cbms, staff.restaurantId) });
  });

  router.put('/compliance/cbms', requireRole('OWNER'), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const cbms = await saveCbmsSettings(deps.prisma, deps.cbms, staff.restaurantId, staff.id, req.body);
    await auditFromRequest(
      deps.prisma,
      req,
      {
        action: 'CBMS_SETTINGS_UPDATED',
        summary: cbms.enabled
          ? `IRD CBMS sync switched on (${cbms.environment === 'LIVE' ? 'live' : 'test server'})`
          : 'IRD CBMS sync switched off',
        entityType: 'CbmsSettings',
        metadata: { enabled: cbms.enabled, environment: cbms.environment },
      },
      deps.logger,
    );
    res.json({ cbms });
  });

  /** "Sync now": retries everything pending for this restaurant, ignoring back-off. */
  router.post('/compliance/cbms/sync', requireRole(...CAN_CORRECT), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const result = await sweepCbms(deps.prisma, deps.cbms, {
      restaurantId: staff.restaurantId,
      force: true,
      limit: 200,
    });
    res.json({ result, cbms: await getCbmsSettings(deps.prisma, deps.cbms, staff.restaurantId) });
  });

  router.get('/compliance/backup', requireRole('OWNER'), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const file = await buildTenantBackup(deps.prisma, staff.restaurantId);
    await auditFromRequest(
      deps.prisma,
      req,
      {
        action: 'BACKUP_DOWNLOADED',
        summary: `Downloaded a full data backup (${file.filename})`,
        metadata: { invoices: file.counts['invoice'] ?? 0, orders: file.counts['order'] ?? 0 },
      },
      deps.logger,
    );
    sendFile(res, file.filename, 'application/json', file.body);
  });

  return router;
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function sendFile(res: Response, filename: string, type: string, body: Buffer): void {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
}

function pathParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new ApiError(400, 'BAD_REQUEST', 'Malformed request path.');
  }
  return value;
}
