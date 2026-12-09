import type { NayaroPrismaClient } from './client';

/**
 * Guards the schema invariants that Prisma cannot express.
 *
 * CHECK constraints enforce rules the type system cannot: that a PAID order
 * has a closing timestamp, that a DINE_IN order has a table, that an invoice's
 * components actually sum to its total. They are hand-written into the
 * migrations because Prisma has no syntax for them, and Prisma does not treat
 * a missing one as drift - a future migration that recreates a table would
 * drop them silently, and `prisma migrate status` would still say
 * "up to date".
 *
 * Losing them would not break anything loudly. It would just quietly permit a
 * bill whose numbers do not add up. So we check on every startup, after
 * migrations, and refuse to run against a weakened schema.
 */

/** Every CHECK constraint the production schema must have. */
export const REQUIRED_CHECK_CONSTRAINTS: ReadonlyArray<{
  readonly table: string;
  readonly constraint: string;
}> = [
  { table: 'OrderTableTransfer', constraint: 'chk_transfer_different_tables' },
  { table: 'CreditRepayment', constraint: 'chk_credit_repayment_amount' },
  { table: 'CreditRepayment', constraint: 'chk_credit_repayment_method' },
  { table: 'CreditRepayment', constraint: 'chk_credit_repayment_reversal' },
  { table: 'Order', constraint: 'chk_order_closed_state' },
  { table: 'Order', constraint: 'chk_order_type_table' },
  { table: 'OrderItem', constraint: 'chk_order_item_quantity' },
  { table: 'OrderItemCancellation', constraint: 'chk_order_item_cancellation_quantity' },
  { table: 'KotItem', constraint: 'chk_kot_item_quantity' },
  { table: 'Invoice', constraint: 'chk_invoice_totals' },
  { table: 'Invoice', constraint: 'chk_invoice_non_negative' },
  { table: 'InvoiceLine', constraint: 'chk_invoice_line_amounts' },
  { table: 'InvoicePrint', constraint: 'chk_invoice_print_copy_sequence' },
  { table: 'Payment', constraint: 'chk_payment_amount' },
  { table: 'PaymentItemAllocation', constraint: 'chk_payment_item_quantity' },
  { table: 'PaymentItemAllocation', constraint: 'chk_payment_item_amount' },
  { table: 'PaymentRefund', constraint: 'chk_refund_amount' },
  { table: 'PaymentRefund', constraint: 'chk_refund_method' },
  { table: 'Expense', constraint: 'chk_expense_amount' },
  { table: 'Expense', constraint: 'chk_expense_method' },
  { table: 'Ingredient', constraint: 'chk_ingredient_stock' },
  { table: 'Ingredient', constraint: 'chk_ingredient_unit' },
  { table: 'RecipeIngredient', constraint: 'chk_recipe_quantity' },
  { table: 'StockMovement', constraint: 'chk_stock_movement' },
  { table: 'StockMovement', constraint: 'chk_stock_kind' },
  { table: 'RestaurantCounter', constraint: 'chk_restaurant_counter_next_value' },
  { table: 'Shift', constraint: 'chk_shift_amounts' },
  { table: 'Shift', constraint: 'chk_shift_closed_state' },
  { table: 'CashMovement', constraint: 'chk_cash_movement_amount' },
];

export interface MissingCheckConstraint {
  readonly table: string;
  readonly constraint: string;
  /** True when the whole table is gone, not merely its constraint. */
  readonly tableMissing: boolean;
}

/**
 * Raised when the live schema is weaker than the schema we shipped. Carries the
 * specific missing constraints so an operator can act, but no file paths and no
 * SQL - this message may surface in a dialog.
 */
export class DatabaseIntegrityError extends Error {
  readonly missing: readonly MissingCheckConstraint[];

  constructor(missing: readonly MissingCheckConstraint[]) {
    const detail = missing.map((m) => `${m.table}.${m.constraint}`).join(', ');
    super(
      `Nayaro RMS cannot start: the database is missing ${String(missing.length)} ` +
        `required integrity constraint(s): ${detail}. This usually means a schema ` +
        `upgrade rebuilt a table without restoring its constraints. Running in this ` +
        `state risks recording bills that do not add up, so startup has been stopped.`,
    );
    this.name = 'DatabaseIntegrityError';
    this.missing = missing;
  }
}

/**
 * Reads the live constraints out of the Postgres catalog and reports which
 * required ones are absent.
 *
 * Deliberately inspects the database rather than the migration files: what a
 * migration once created and what the table looks like now are different
 * questions, and only the second one matters.
 */
export async function findMissingCheckConstraints(
  prisma: NayaroPrismaClient,
): Promise<MissingCheckConstraint[]> {
  const tables = await prisma.$queryRaw<{ name: string }[]>`
    SELECT c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND n.nspname = current_schema()
  `;
  const checks = await prisma.$queryRaw<{ table: string; constraint: string }[]>`
    SELECT c.relname AS "table", con.conname AS "constraint"
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE con.contype = 'c' AND n.nspname = current_schema()
  `;

  const tableNames = new Set(tables.map((row) => row.name));
  const present = new Set(checks.map((row) => `${row.table}.${row.constraint}`));
  const missing: MissingCheckConstraint[] = [];

  for (const required of REQUIRED_CHECK_CONSTRAINTS) {
    if (!tableNames.has(required.table)) {
      missing.push({ ...required, tableMissing: true });
    } else if (!present.has(`${required.table}.${required.constraint}`)) {
      missing.push({ ...required, tableMissing: false });
    }
  }

  return missing;
}

/**
 * Startup gate. Throws `DatabaseIntegrityError` if anything is missing.
 *
 * Must run AFTER migrations: a migration is exactly the thing that can remove
 * a constraint, so checking beforehand would validate the wrong schema.
 */
export async function assertDatabaseIntegrity(prisma: NayaroPrismaClient): Promise<void> {
  const missing = await findMissingCheckConstraints(prisma);
  if (missing.length > 0) {
    throw new DatabaseIntegrityError(missing);
  }
}
