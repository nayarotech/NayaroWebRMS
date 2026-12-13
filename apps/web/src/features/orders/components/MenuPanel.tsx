import { Plus, Search } from 'lucide-react';
import { useMemo, useState, type JSX, type ReactNode } from 'react';
import type { MenuCategorySummary } from '@nayaro/shared';
import { cn } from '@/lib/utils';
import { formatPaisa } from '@/lib/money';

export interface MenuPanelProps {
  readonly categories: readonly MenuCategorySummary[];
  readonly onAdd: (menuItemId: string) => void;
  readonly busy: boolean;
  /** How many of each dish are already on this order, keyed by menu item id. */
  readonly inOrder?: ReadonlyMap<string, number>;
  /** Rendered at the right of the toolbar (e.g. Move table). */
  readonly toolbar?: ReactNode;
}

/**
 * The left-hand half of the POS: search, categories, and a grid of dishes.
 *
 * Built for speed above all else. One tap adds one plate - no confirmation
 * dialog, no quantity prompt, no "added to order" toast to dismiss. The order
 * on the right is the confirmation, and each tile also shows how many of it
 * are already on the order, so a second tap is a deliberate one.
 *
 * Search and categories stay pinned while the dishes scroll.
 */
export function MenuPanel({ categories, onAdd, busy, inOrder, toolbar }: MenuPanelProps): JSX.Element {
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const query = search.trim().toLowerCase();
  const visible = useMemo(() => {
    // Searching looks across the whole menu, not the selected tab. A cashier
    // typing "coke" wants the Coke, not to be told it is not in Momo.
    const scoped =
      query.length > 0 || categoryId === null
        ? categories
        : categories.filter((category) => category.id === categoryId);

    return scoped
      .map((category) => ({
        ...category,
        items:
          query.length === 0
            ? category.items
            : category.items.filter(
                (item) =>
                  item.name.toLowerCase().includes(query) ||
                  (item.nameNp ?? '').toLowerCase().includes(query),
              ),
      }))
      .filter((category) => category.items.length > 0);
  }, [categories, categoryId, query]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="border-border bg-surface sticky top-0 z-10 border-b">
        <div className="flex items-center gap-2 px-4 pt-3 sm:px-5">
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search
              aria-hidden
              size={17}
              className="text-muted-3 pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
              placeholder="Search dishes, English or नेपाली"
              aria-label="Search the menu"
              className="bg-surface-2 border-border-2 focus:border-accent focus:ring-accent/18 h-11 w-full rounded-control border pr-3 pl-9.5 text-body outline-none focus:ring-3"
            />
          </div>
          {query.length > 0 && (
            <span className="text-muted-2 hidden text-caption sm:inline">Searching all categories</span>
          )}
          {toolbar !== undefined && <div className="ml-auto flex items-center gap-2">{toolbar}</div>}
        </div>

        <div
          role="tablist"
          aria-label="Menu categories"
          className="flex gap-1 overflow-x-auto px-4 pt-2.5 pb-2.5 sm:px-5"
        >
          <CategoryTab
            label="All"
            active={categoryId === null}
            onClick={() => {
              setCategoryId(null);
            }}
          />
          {categories.map((category) => (
            <CategoryTab
              key={category.id}
              label={category.name}
              sublabel={category.nameNp}
              active={categoryId === category.id}
              onClick={() => {
                setCategoryId(category.id);
              }}
            />
          ))}
        </div>
      </div>

      <div className="px-4 pt-4 pb-24 sm:px-5 md:pb-6">
        {visible.length === 0 ? (
          <p className="border-border-3 text-muted rounded-card border border-dashed px-4 py-10 text-center text-body">
            {query.length > 0
              ? `Nothing on the menu matches "${search.trim()}".`
              : 'Nothing to sell here yet. Add dishes in Menu.'}
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            {visible.map((category) => (
              <section key={category.id} aria-label={category.name}>
                <h3 className="mb-2 flex items-baseline gap-2 text-caption">
                  <span className="text-text-2 font-semibold">{category.name}</span>
                  {category.nameNp !== null && category.nameNp !== undefined && (
                    <span className="text-muted-2">{category.nameNp}</span>
                  )}
                  <span className="text-muted-3">{category.items.length}</span>
                </h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(138px,1fr))] gap-2">
                  {category.items.map((item) => {
                    const count = inOrder?.get(item.id) ?? 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          onAdd(item.id);
                        }}
                        aria-label={`Add ${item.name}, ${formatPaisa(item.pricePaisa)}${count > 0 ? `, ${String(count)} on the order` : ''}`}
                        className={cn(
                          'group bg-surface relative flex min-h-[92px] flex-col items-start rounded-card border p-3 text-left',
                          'transition-[background-color,border-color,transform] duration-100 active:scale-[0.97]',
                          'focus-visible:ring-accent/50 outline-none focus-visible:ring-2',
                          'disabled:cursor-wait disabled:opacity-60',
                          count > 0
                            ? 'border-accent/60 bg-accent-soft'
                            : 'border-border-2 hover:border-accent/60 hover:bg-surface-2',
                        )}
                      >
                        {count > 0 && (
                          <span
                            aria-hidden
                            className="bg-accent absolute top-2 right-2 grid h-5.5 min-w-5.5 place-items-center rounded-[4px] px-1 text-[12px] font-bold text-white"
                          >
                            {count}
                          </span>
                        )}
                        <span className={cn('text-[14px] leading-snug font-semibold', count > 0 && 'pr-6')}>
                          {item.name}
                        </span>
                        {item.nameNp !== null && (
                          <span className="text-muted-2 text-[12px] leading-snug">{item.nameNp}</span>
                        )}
                        {(item.components?.length ?? 0) > 0 && (
                          <span className="text-muted-2 mt-0.5 block text-[11.5px] leading-snug">
                            {item
                              .components!.map((part) => `${part.quantity} × ${part.name}`)
                              .join(', ')}
                          </span>
                        )}
                        <span className="mt-auto flex w-full items-baseline gap-2 pt-2">
                          <span className="text-text text-[14px] font-semibold">
                            {formatPaisa(item.pricePaisa)}
                          </span>
                          {item.promotion && (
                            <span className="text-serial text-[11.5px] font-medium">
                              {item.promotion.rateBp / 100}% off{' '}
                              <del className="text-muted-2 font-normal">
                                {formatPaisa(item.promotion.regularUnitPricePaisa)}
                              </del>
                            </span>
                          )}
                          <Plus
                            aria-hidden
                            size={16}
                            strokeWidth={2.4}
                            className="text-muted-3 group-hover:text-accent ml-auto shrink-0 transition-colors"
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CategoryTab({
  label,
  sublabel,
  active,
  onClick,
}: {
  label: string;
  sublabel?: string | null;
  active: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex h-10 shrink-0 items-center gap-1.5 rounded-control px-3.5 text-[13.5px] font-semibold whitespace-nowrap transition-colors',
        'focus-visible:ring-accent/50 outline-none focus-visible:ring-2',
        active ? 'bg-selected text-on-selected' : 'text-text-2 hover:bg-neutral-tint',
      )}
    >
      {label}
      {sublabel !== undefined && sublabel !== null && (
        <span className={cn('text-[12px] font-normal', active ? 'text-on-selected/70' : 'text-muted-2')}>
          {sublabel}
        </span>
      )}
    </button>
  );
}
