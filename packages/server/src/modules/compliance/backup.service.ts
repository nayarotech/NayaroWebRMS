import { createHash } from 'node:crypto';
import type { NayaroPrismaClient } from '@nayaro/database';

/**
 * A complete, self-describing copy of one restaurant's data, for the owner to
 * keep (IRD requires authorised users to be able to take a backup).
 *
 * WHAT IS LEFT OUT, deliberately: secrets and things that only matter while
 * the system is running - staff password hashes, sign-in sessions, guest
 * device tokens, the encrypted CBMS password, and request-retry receipts.
 * Everything financial and operational is included, voided documents too.
 *
 * The file carries a SHA-256 of its `data` section, so a copy can later be
 * checked for alteration. Restoring is done by Nayaro support from this file
 * or from the server's database backups; a self-service overwrite of live,
 * immutable tax records is intentionally not offered.
 */

const DIRECT_MODELS = [
  'restaurantSettings',
  'restaurantCounter',
  'staff',
  'restaurantArea',
  'restaurantTable',
  'menuCategory',
  'menuItem',
  'order',
  'kot',
  'invoice',
  'creditNote',
  'payment',
  'paymentRefund',
  'shift',
  'cashMovement',
  'expense',
  'ingredient',
  'stockMovement',
  'menuAvailabilityChange',
  'recipeChange',
  'customer',
  'creditRepayment',
  'orderTableTransfer',
  'offer',
  'loyaltyEntry',
  'payrollProfile',
  'payrollRecord',
  'payrollPayment',
  'payrollAudit',
  'auditLog',
  'onlineSettings',
  'onlineOrder',
  'guestSettings',
  'guestOfferRedemption',
  'guestCampaign',
  'guestCheckIn',
  'guestMessage',
  'complianceActivation',
  'subscription',
  'subscriptionEvent',
  'subscriptionPayment',
  'cbmsSettings',
] as const;

/** Children without a restaurantId, scoped through their parent. */
const CHILD_MODELS: readonly { model: string; where: (restaurantId: string) => object }[] = [
  { model: 'orderItem', where: (restaurantId) => ({ order: { restaurantId } }) },
  { model: 'orderItemCancellation', where: (restaurantId) => ({ orderItem: { order: { restaurantId } } }) },
  { model: 'kotItem', where: (restaurantId) => ({ kot: { restaurantId } }) },
  { model: 'invoiceLine', where: (restaurantId) => ({ invoice: { restaurantId } }) },
  { model: 'invoicePrint', where: (restaurantId) => ({ invoice: { restaurantId } }) },
  { model: 'paymentItemAllocation', where: (restaurantId) => ({ payment: { restaurantId } }) },
  { model: 'recipeIngredient', where: (restaurantId) => ({ menuItem: { restaurantId } }) },
];

/** Columns never written to a backup. */
const OMIT: Readonly<Record<string, readonly string[]>> = {
  staff: ['passwordHash'],
  cbmsSettings: ['passwordCipher'],
};

type Delegate = { findMany: (args: object) => Promise<Record<string, unknown>[]> };

export interface TenantBackup {
  readonly format: 'nayaro-rms-backup';
  readonly version: 1;
  readonly createdAt: string;
  readonly restaurant: { readonly id: string; readonly name: string; readonly panNumber: string };
  readonly counts: Readonly<Record<string, number>>;
  readonly sha256: string;
  readonly data: Readonly<Record<string, unknown>>;
}

export async function buildTenantBackup(
  prisma: NayaroPrismaClient,
  restaurantId: string,
): Promise<{ filename: string; body: Buffer; counts: Record<string, number> }> {
  const client = prisma as unknown as Record<string, Delegate>;
  const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
  const data: Record<string, unknown> = { restaurant };
  const counts: Record<string, number> = {};

  const dump = async (model: string, where: object): Promise<void> => {
    const delegate = client[model];
    if (!delegate) return;
    const rows = await delegate.findMany({ where });
    const omit = OMIT[model] ?? [];
    data[model] =
      omit.length === 0
        ? rows
        : rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !omit.includes(key))));
    counts[model] = rows.length;
  };

  for (const model of DIRECT_MODELS) await dump(model, { restaurantId });
  for (const child of CHILD_MODELS) await dump(child.model, child.where(restaurantId));

  const dataJson = JSON.stringify(data);
  const backup: TenantBackup = {
    format: 'nayaro-rms-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    restaurant: { id: restaurant.id, name: restaurant.name, panNumber: restaurant.panNumber },
    counts,
    sha256: createHash('sha256').update(dataJson, 'utf8').digest('hex'),
    data,
  };
  const stamp = backup.createdAt.slice(0, 19).replace(/[:T]/g, '-');
  return {
    filename: `nayaro-backup_${restaurant.slug}_${stamp}.json`,
    body: Buffer.from(JSON.stringify(backup), 'utf8'),
    counts,
  };
}

/**
 * Checks a backup file: right format, and its data unchanged since it was
 * made. Returns what it contains, so an owner can confirm a copy is good
 * before relying on it.
 */
export function verifyTenantBackup(raw: unknown): {
  valid: boolean;
  message: string;
  restaurant?: { name: string; panNumber: string };
  createdAt?: string;
  counts?: Record<string, number>;
} {
  if (typeof raw !== 'object' || raw === null) return { valid: false, message: 'Not a Nayaro RMS backup file.' };
  const file = raw as Partial<TenantBackup>;
  if (file.format !== 'nayaro-rms-backup' || file.version !== 1 || !file.data || !file.sha256) {
    return { valid: false, message: 'Not a Nayaro RMS backup file.' };
  }
  const actual = createHash('sha256').update(JSON.stringify(file.data), 'utf8').digest('hex');
  if (actual !== file.sha256) {
    return { valid: false, message: 'This backup has been altered or damaged: its checksum does not match.' };
  }
  return {
    valid: true,
    message: 'Backup is complete and unaltered.',
    ...(file.restaurant ? { restaurant: { name: file.restaurant.name, panNumber: file.restaurant.panNumber } } : {}),
    ...(file.createdAt ? { createdAt: file.createdAt } : {}),
    ...(file.counts ? { counts: { ...file.counts } } : {}),
  };
}
