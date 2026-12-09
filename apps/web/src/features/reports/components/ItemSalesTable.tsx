import { useMemo, useState, type JSX, type ReactNode } from 'react';
import { Search, UtensilsCrossed } from 'lucide-react';
import type { DailyReportResponse, ItemSalesDto } from '@nayaro/shared';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/States';
import { cn } from '@/lib/utils';
import { formatPaisa } from '@/lib/money';

type SortKey = 'amount' | 'quantity' | 'name';

const SORTS: readonly { readonly key: SortKey; readonly label: string }[] = [
  { key: 'amount', label: 'Most money' },
  { key: 'quantity', label: 'Most sold' },
  { key: 'name', label: 'A to Z' },
];

/**
 * Every item sold on the day, like a sales register page: what, how many, at
 * what price, for how much - with the total underneath so it can be checked
 * against the bills. Category chips and a search box instead of hidden menus.
 */
export function ItemSalesTable({ report }: { readonly report: DailyReportResponse }): JSX.Element {
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('amount');

  const categories = useMemo(
    () =>
      [...report.categories].sort((a, b) => b.totalPaisa - a.totalPaisa).map((row) => row.category),
    [report.categories],
  );

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = report.items.filter(
      (item) =>
        (category === null || item.category === category) &&
        (needle.length === 0 || item.name.toLowerCase().includes(needle)),
    );
    return filtered.sort(compare(sort));
  }, [report.items, category, query, sort]);

  const totalQty = rows.reduce((sum, item) => sum + item.quantity, 0);
  const totalAmount = rows.reduce((sum, item) => sum + item.totalPaisa, 0);
  const topAmount = Math.max(1, ...rows.map((item) => item.totalPaisa));

  return (
    <Card>
      <CardHeader
        title="Items sold"
        description="Every dish sold, with quantity and amount. Prices are before discount, service charge and VAT."
      />

      {report.items.length === 0 ? (
        <EmptyState
          icon={UtensilsCrossed}
          title="Nothing sold yet"
          description="Items appear here once a bill is issued."
          className="py-12"
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 px-5 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <Chip active={category === null} onClick={() => setCategory(null)}>
                All items
              </Chip>
              {categories.map((name) => (
                <Chip key={name} active={category === name} onClick={() => setCategory(name)}>
                  {name}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="border-border-2 bg-field focus-within:border-accent flex h-11 min-w-56 flex-1 items-center gap-2 rounded-control border px-3 sm:max-w-sm">
                <Search size={17} aria-hidden className="text-muted-2" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Find a dish…"
                  aria-label="Find a dish"
                  className="text-body placeholder:text-muted-3 h-full flex-1 bg-transparent outline-none"
                />
              </label>
              <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Sort items">
                <span className="text-muted mr-1 text-caption font-semibold">Sort:</span>
                {SORTS.map((option) => (
                  <Chip
                    key={option.key}
                    active={sort === option.key}
                    onClick={() => setSort(option.key)}
                    small
                  >
                    {option.label}
                  </Chip>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="bg-surface-2 border-border text-muted border-y text-caption font-bold tracking-wide uppercase">
                  <th className="w-12 py-3 pl-5 text-center">#</th>
                  <th className="px-3 py-3">Dish</th>
                  <th className="hidden px-3 py-3 md:table-cell">Category</th>
                  <th className="px-3 py-3 text-right">Qty</th>
                  <th className="hidden px-3 py-3 text-right sm:table-cell">Rate</th>
                  <th className="py-3 pr-5 pl-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-muted py-10 text-center text-body">
                      No dish matches “{query}”.
                    </td>
                  </tr>
                ) : (
                  rows.map((item, index) => (
                    <tr
                      key={`${item.category}:${item.name}`}
                      className="border-border hover:bg-surface-2 border-b transition-colors last:border-b-0"
                    >
                      <td className="text-muted-2 py-3.5 pl-5 text-center text-body tabular-nums">
                        {index + 1}
                      </td>
                      <td className="px-3 py-3.5">
                        <p className="text-[0.95rem] font-bold">{item.name}</p>
                        <div className="bg-neutral-tint mt-1.5 h-1 w-full max-w-48 overflow-hidden rounded-full">
                          <div
                            className="bg-text-3/40 h-full rounded-full"
                            style={{
                              width: `${String(Math.max(4, (item.totalPaisa / topAmount) * 100))}%`,
                            }}
                          />
                        </div>
                      </td>
                      <td className="text-muted hidden px-3 py-3.5 text-body md:table-cell">
                        {item.category}
                      </td>
                      <td className="px-3 py-3.5 text-right">
                        <span className="text-[0.95rem] font-bold tabular-nums">
                          {item.quantity}
                        </span>
                      </td>
                      <td className="text-muted hidden px-3 py-3.5 text-right text-body tabular-nums sm:table-cell">
                        {formatPaisa(Math.round(item.totalPaisa / Math.max(1, item.quantity)))}
                      </td>
                      <td className="py-3.5 pr-5 pl-3 text-right text-[0.95rem] font-bold tabular-nums">
                        {formatPaisa(item.totalPaisa)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr className="border-border bg-surface-2 border-t-2">
                    <td className="py-4 pl-5" />
                    <td className="px-3 py-4 text-heading font-extrabold" colSpan={1}>
                      Total
                      <span className="text-muted ml-2 text-caption font-semibold">
                        {rows.length} dish{rows.length === 1 ? '' : 'es'}
                        {category !== null && ` in ${category}`}
                      </span>
                    </td>
                    <td className="hidden md:table-cell" />
                    <td className="px-3 py-4 text-right text-heading font-extrabold tabular-nums">
                      {totalQty}
                    </td>
                    <td className="hidden sm:table-cell" />
                    <td className="py-4 pr-5 pl-3 text-right text-heading font-extrabold tabular-nums">
                      {formatPaisa(totalAmount)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

function compare(sort: SortKey): (a: ItemSalesDto, b: ItemSalesDto) => number {
  if (sort === 'quantity') return (a, b) => b.quantity - a.quantity || b.totalPaisa - a.totalPaisa;
  if (sort === 'name') return (a, b) => a.name.localeCompare(b.name);
  return (a, b) => b.totalPaisa - a.totalPaisa || b.quantity - a.quantity;
}

function Chip({
  active,
  onClick,
  children,
  small = false,
}: {
  readonly active: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
  readonly small?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-full border font-semibold transition-colors',
        small ? 'h-8 px-3 text-[0.75rem]' : 'h-10 px-4 text-[0.875rem]',
        active
          ? 'border-text bg-text text-surface'
          : 'border-border-2 bg-surface text-text-2 hover:border-border-4 hover:text-text',
      )}
    >
      {children}
    </button>
  );
}
