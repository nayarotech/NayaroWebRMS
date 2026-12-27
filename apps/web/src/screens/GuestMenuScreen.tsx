import { useMemo, useState, type JSX } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { CustomerMenuResponse } from '@nayaro/shared';
import { apiClient, ApiRequestError } from '@/services/apiClient';
import { formatPaisa } from '@/lib/money';
import { cn } from '@/lib/utils';
import { Search } from 'lucide-react';
import { RmsMark } from '@/components/brand/Brand';
import { GuestJoinCard } from '@/features/guests/GuestJoinCard';

/** Guest menu at /m/:workspace. Sends no staff credentials and opens no live connection. */
export function GuestMenuScreen(): JSX.Element {
  const workspace = (useParams()['workspace'] ?? '').toLowerCase();
  const validLink = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(workspace);
  // A table's QR code adds ?t=<token> so a guest who joins is checked in at that table.
  const [searchParams] = useSearchParams();
  const tableToken = searchParams.get('t');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const menu = useQuery({
    queryKey: ['customer-menu', workspace],
    enabled: validLink,
    queryFn: () =>
      apiClient.getPublic<CustomerMenuResponse>(
        `/public/menu?workspace=${encodeURIComponent(workspace)}`,
      ),
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: (attempt, error) =>
      !(error instanceof ApiRequestError && error.status === 404) && attempt < 1,
  });
  const categories = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    const source = menu.data?.categories ?? [];
    const selectedExists = source.some((row) => row.id === categoryId);
    return source
      .filter(
        (category) =>
          term.length > 0 || categoryId === null || !selectedExists || category.id === categoryId,
      )
      .map((category) => ({
        ...category,
        items: category.items.filter(
          (item) =>
            term.length === 0 ||
            [item.name, item.nameNp ?? '', ...item.components.map((part) => part.name)].some(
              (text) => text.toLocaleLowerCase().includes(term),
            ),
        ),
      }))
      .filter((category) => category.items.length > 0);
  }, [menu.data, categoryId, search]);
  const unavailable =
    !validLink || (menu.error instanceof ApiRequestError && menu.error.status === 404);

  const charges =
    menu.data === undefined
      ? []
      : [
          menu.data.charges.vatRateBp > 0 && !menu.data.charges.pricesIncludeVat
            ? `${menu.data.charges.vatRateBp / 100}% VAT`
            : null,
          menu.data.charges.serviceChargeRateBp > 0
            ? `${menu.data.charges.serviceChargeRateBp / 100}% service charge`
            : null,
        ].filter((part): part is string => part !== null);

  return (
    <div className="bg-base text-text min-h-dvh">
      {unavailable || menu.data === undefined ? (
        <div className="mx-auto max-w-2xl px-5 pb-10">
          <header className="border-border-2 flex items-center gap-2 border-b py-4">
            <RmsMark className="size-7" />
            <span className="text-muted text-caption font-medium">Restaurant menu</span>
          </header>
          {unavailable ? (
            <Message title="Menu unavailable" body="Please ask a member of staff for the menu." />
          ) : menu.isPending ? (
            <p role="status" className="py-12 text-center">
              Opening the menu…
            </p>
          ) : (
            <Message
              title="Could not open the menu"
              body="Check your internet connection and try again. If it still won’t open, ask a member of staff."
            >
              <Refresh
                busy={menu.isFetching}
                onClick={() => {
                  void menu.refetch();
                }}
              />
            </Message>
          )}
        </div>
      ) : (
        <>
          {/* The masthead belongs to the restaurant: its name, where it is, how to call. */}
          <header className="bg-surface border-border relative border-b">
            <div className="relative mx-auto max-w-2xl px-5 pt-8 pb-7">
              <h1 className="font-display mt-1 text-[2.25rem] leading-[1.02] font-bold tracking-[-0.02em] text-balance">
                {menu.data.restaurant.name}
              </h1>
              {(menu.data.restaurant.address || menu.data.restaurant.phone) && (
                <p className="text-muted mt-3 text-[15px]">
                  {menu.data.restaurant.address}
                  {menu.data.restaurant.address && menu.data.restaurant.phone && ' · '}
                  {menu.data.restaurant.phone && (
                    <a href={`tel:${menu.data.restaurant.phone.replace(/[^0-9+]/g, '')}`} className="underline-offset-4 hover:underline">
                      {menu.data.restaurant.phone}
                    </a>
                  )}
                </p>
              )}
              <p className="border-border mt-5 border-t pt-4 text-[15px] font-medium">
                Found something you like? Ask our team to place your order.
              </p>
              {menu.data.charges.pricesIncludeVat && (
                <p className="text-muted mt-1 text-[13px]">
                  Prices include {menu.data.charges.vatRateBp / 100}% VAT.
                </p>
              )}
              {charges.length > 0 && (
                <p className="text-muted mt-1 text-[13px]">
                  Prices exclude {charges.join(' and ')}, where applicable.
                </p>
              )}
              <GuestJoinCard workspace={workspace} table={tableToken} />
            </div>
          </header>

          <div className="border-border-2 bg-surface sticky top-0 z-10 border-b">
            <div className="mx-auto max-w-2xl px-5 pt-3">
              <label className="relative block">
                <span className="sr-only">Search dishes</span>
                <Search
                  aria-hidden
                  size={18}
                  className="text-muted-2 pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search dishes or set menus"
                  className="bg-field border-border-3 focus:border-accent focus:ring-accent/18 h-12 w-full rounded-control border pr-3 pl-10 text-[1rem] outline-none focus:ring-3"
                />
              </label>
              <nav aria-label="Menu categories" className="-mx-5 mt-1 flex overflow-x-auto px-3">
                <Category label="All" active={categoryId === null} onClick={() => setCategoryId(null)} />
                {menu.data.categories.map((category) => (
                  <Category
                    key={category.id}
                    label={category.name}
                    active={categoryId === category.id}
                    onClick={() => setCategoryId(category.id)}
                  />
                ))}
              </nav>
            </div>
          </div>

          <main className="mx-auto max-w-2xl px-5 pb-10">
            <div className="text-muted my-4 flex items-center justify-between gap-3 text-caption">
              <p role="status">
                {menu.isError
                  ? 'Could not refresh. Prices and availability may have changed.'
                  : `Updated ${new Date(menu.dataUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
              </p>
              <Refresh
                busy={menu.isFetching}
                onClick={() => {
                  void menu.refetch();
                }}
              />
            </div>
            {categories.length === 0 ? (
              <Message
                title={search.trim() ? 'No dishes found' : 'The menu is being prepared'}
                body={
                  search.trim()
                    ? 'Try another name or clear your search.'
                    : 'Please ask our team what’s available today.'
                }
              />
            ) : (
              <div className="space-y-9">
                {categories.map((category) => (
                  <section key={category.id} aria-label={category.name}>
                    <h2 className="border-text flex items-baseline gap-2 border-b-2 pb-2">
                      <span className="font-display text-[1.375rem] font-bold tracking-[-0.01em]">
                        {category.name}
                      </span>
                      {category.nameNp && (
                        <span lang="ne" className="text-muted text-[1rem]">
                          {category.nameNp}
                        </span>
                      )}
                    </h2>
                    <ul className="divide-border divide-y">
                      {category.items.map((item) => (
                        <li key={item.id} className={cn('py-4', !item.isAvailable && 'opacity-60')}>
                          <div className="flex items-baseline gap-2">
                            <h3 className="text-[1.0625rem] font-semibold">{item.name}</h3>
                            <span
                              aria-hidden
                              className="border-border-4 min-w-6 flex-1 translate-y-[-3px] border-b border-dotted"
                            />
                            <p className="shrink-0 text-[1.0625rem] font-semibold">
                              {formatPaisa(item.pricePaisa)}
                            </p>
                          </div>
                          {item.nameNp && (
                            <p lang="ne" className="text-muted mt-0.5 text-[15px]">
                              {item.nameNp}
                            </p>
                          )}
                          {item.promotion && (
                            <p className="text-serial mt-1.5 text-caption font-semibold">
                              {item.promotion.name} · {item.promotion.rateBp / 100}% off{' '}
                              <del className="text-muted-2 font-normal">
                                {formatPaisa(item.promotion.regularUnitPricePaisa)}
                              </del>
                            </p>
                          )}
                          {item.components.length > 0 && (
                            <p className="text-muted mt-1.5 text-[14px]">
                              Set menu ·{' '}
                              {item.components
                                .map((part) => `${part.quantity} × ${part.name}`)
                                .join(', ')}
                            </p>
                          )}
                          {!item.isAvailable && (
                            <p className="text-text-2 mt-1.5 text-caption font-semibold">
                              Unavailable today
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </main>
        </>
      )}
      <footer className="text-muted-2 flex items-center justify-center gap-2 pb-8 text-caption">
        <RmsMark className="size-4" />
        Menu by Nayaro RMS
      </footer>
    </div>
  );
}

function Category({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'relative flex h-12 shrink-0 items-center px-3 text-[15px] font-semibold whitespace-nowrap',
        active
          ? 'text-text after:bg-accent after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-t-[2px]'
          : 'text-muted hover:text-text',
      )}
    >
      {label}
    </button>
  );
}
function Refresh({ busy, onClick }: { busy: boolean; onClick: () => void }): JSX.Element {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="border-border-3 hover:bg-surface-2 min-h-10 shrink-0 rounded-control border px-3 text-caption font-semibold disabled:opacity-50"
    >
      {busy ? 'Refreshing…' : 'Refresh'}
    </button>
  );
}
function Message({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: JSX.Element;
}): JSX.Element {
  return (
    <section className="py-12 text-center">
      <h1 className="font-display text-title font-bold">{title}</h1>
      <p className="text-muted mx-auto mt-2 mb-4 max-w-sm text-sm">{body}</p>
      {children}
    </section>
  );
}
