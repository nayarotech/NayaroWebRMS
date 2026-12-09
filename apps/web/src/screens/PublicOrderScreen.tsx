import { useMemo, useState, type JSX, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Bike, CheckCircle2, Clock, Loader2, MapPin, Minus, Phone, Plus, ShoppingBag, Store, XCircle } from 'lucide-react';
import type {
  DeliveryTier,
  OnlineFulfilment,
  PlaceOnlineOrderRequest,
  PlaceOnlineOrderResponse,
  PublicOnlineOrderStatus,
  PublicOnlineResponse,
} from '@nayaro/shared';
import { apiClient, ApiRequestError } from '@/services/apiClient';
import { NayaroLogo } from '@/components/layout/NayaroBrand';
import { formatPaisa } from '@/lib/money';
import { cn } from '@/lib/utils';
import { readStorage, writeStorage } from '@/lib/storage';
import { DeliveryMap, type LatLng } from '@/features/online/DeliveryMap';
import { PlaceSearch, reverseGeocode } from '@/features/online/PlaceSearch';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/**
 * The guest's online ordering page at /order/:workspace. No staff credentials,
 * no live connection. Prices and the delivery fee shown here are a preview:
 * the server re-prices everything when the order is placed.
 */
export function PublicOrderScreen(): JSX.Element {
  const workspace = (useParams()['workspace'] ?? '').toLowerCase();
  const [params, setParams] = useSearchParams();
  const token = params.get('t');

  if (token !== null) {
    return (
      <Shell>
        <OrderStatus
          token={token}
          onNewOrder={() => {
            setParams({});
          }}
        />
      </Shell>
    );
  }
  return (
    <Shell>
      <Ordering
        workspace={workspace}
        onPlaced={(placed) => {
          writeStorage(`nayaro.online.${workspace}`, placed.trackingToken);
          setParams({ t: placed.trackingToken });
          window.scrollTo({ top: 0 });
        }}
      />
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="bg-base min-h-dvh">
      <div className="mx-auto max-w-5xl px-4 pb-32 lg:pb-10">
        <header className="border-border-2 flex items-center gap-2 border-b py-4">
          <NayaroLogo compact className="size-7" />
          <span className="text-muted text-xs font-semibold">Online ordering</span>
        </header>
        {children}
      </div>
    </div>
  );
}

// --- ordering -----------------------------------------------------------------------

function Ordering({ workspace, onPlaced }: { workspace: string; onPlaced: (placed: PlaceOnlineOrderResponse) => void }): JSX.Element {
  const page = useQuery({
    queryKey: ['public-online', workspace],
    queryFn: () => apiClient.getPublic<PublicOnlineResponse>(`/public/online?workspace=${encodeURIComponent(workspace)}`),
    refetchInterval: 60_000,
    retry: (attempt, error) => !(error instanceof ApiRequestError && error.status === 404) && attempt < 1,
  });
  const [cart, setCart] = useState<Record<string, number>>({});
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [chosenMode, setFulfilment] = useState<OnlineFulfilment>('PICKUP');
  const [checkout, setCheckout] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [address, setAddress] = useState('');
  const [point, setPoint] = useState<LatLng | null>(null);
  const previous = readStorage(`nayaro.online.${workspace}`);

  const data = page.data;
  // Only one way offered? Then that is the way, whatever was tapped before.
  const fulfilment: OnlineFulfilment =
    data && !data.pickupEnabled && data.deliveryEnabled ? 'DELIVERY' : data && !data.deliveryEnabled ? 'PICKUP' : chosenMode;

  const place = useMutation({
    mutationFn: (body: PlaceOnlineOrderRequest) => apiClient.postPublic<PlaceOnlineOrderResponse>('/public/online/orders', body),
    onSuccess: (placed) => {
      setCart({});
      onPlaced(placed);
    },
  });

  const items = useMemo(() => new Map((data?.categories ?? []).flatMap((c) => c.items.map((item) => [item.id, item] as const))), [data]);
  const lines = Object.entries(cart)
    .filter(([, qty]) => qty > 0)
    .flatMap(([id, quantity]) => {
      const item = items.get(id);
      return item ? [{ item, quantity }] : [];
    });
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.item.pricePaisa, 0);

  const distanceKm = data?.store && point ? haversineKm(data.store, point) : null;
  const tier = distanceKm !== null && data ? tierFor(data.deliveryTiers, distanceKm) : null;
  const maxKm = data?.deliveryTiers.at(-1)?.upToKm ?? 0;
  const fee = fulfilment === 'DELIVERY' ? (tier?.feePaisa ?? 0) : 0;
  const total = subtotal + fee;
  const tierMin = fulfilment === 'DELIVERY' ? (tier?.minOrderPaisa ?? 0) : 0;
  const minimum = Math.max(data?.minOrderPaisa ?? 0, tierMin);

  const problems: string[] = [];
  if (count === 0) problems.push('Add at least one dish.');
  if (subtotal < minimum) problems.push(`Minimum order is ${formatPaisa(minimum)}.`);
  if (fulfilment === 'DELIVERY' && point === null) problems.push('Choose your delivery address.');
  if (fulfilment === 'DELIVERY' && point !== null && tier === null) problems.push(`Sorry, we deliver up to ${String(maxKm)} km. This address is ${distanceKm?.toFixed(1) ?? '?'} km away.`);
  if (name.trim().length < 2) problems.push('Enter your name.');
  if (!/^\+?[0-9][0-9 -]{5,18}[0-9]$/.test(phone.trim())) problems.push('Enter a phone number.');

  if (page.isPending) return <Centered><Loader2 className="text-muted animate-spin" /></Centered>;
  if (!data) {
    return <Message icon={XCircle} title="Online ordering unavailable" body="This restaurant is not taking online orders here. Please call them instead." />;
  }

  const setQty = (id: string, quantity: number): void => setCart((current) => ({ ...current, [id]: Math.max(0, Math.min(50, quantity)) }));
  const shownCategories = data.categories.filter((category) => categoryId === null || category.id === categoryId);

  return (
    <div className="pt-5">
      <section className="mb-5">
        <h1 className="text-display font-extrabold tracking-tight">{data.restaurant.name}</h1>
        <p className="text-muted mt-1 text-body">{data.restaurant.address}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-body font-bold', data.isOpen ? 'bg-ok/12 text-ok-fg' : 'bg-danger/10 text-danger-fg')}>
            <span className={cn('size-2 rounded-full', data.isOpen ? 'bg-ok' : 'bg-danger')} />
            {data.isOpen ? 'Open for orders' : 'Closed for online orders'}
          </span>
          <a href={`tel:${data.restaurant.phone}`} className="text-accent inline-flex items-center gap-1.5 text-body font-bold">
            <Phone size={15} aria-hidden /> {data.restaurant.phone}
          </a>
        </div>
        {data.closedReason && <p className="bg-warn/10 border-warn/30 text-warn-fg mt-3 rounded-control border px-4 py-3 text-body font-semibold">{data.closedReason}</p>}
        {previous !== null && (
          <a href={`?t=${encodeURIComponent(previous)}`} className="text-accent mt-3 inline-block text-body font-bold hover:underline">
            See your last order →
          </a>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0">
          {(data.pickupEnabled || data.deliveryEnabled) && (
            <div className="bg-neutral-tint mb-5 grid grid-cols-2 gap-1 rounded-control p-1">
              {data.pickupEnabled && (
                <ModeButton active={fulfilment === 'PICKUP'} onClick={() => setFulfilment('PICKUP')} icon={Store} title="Pickup" note={`Ready in about ${String(data.pickupPrepMinutes)} min`} />
              )}
              {data.deliveryEnabled && (
                <ModeButton active={fulfilment === 'DELIVERY'} onClick={() => setFulfilment('DELIVERY')} icon={Bike} title="Delivery" note={`About ${String(data.deliveryPrepMinutes)} min · up to ${String(maxKm)} km`} />
              )}
            </div>
          )}

          <div className="sticky top-0 z-10 -mx-4 mb-3 flex gap-2 overflow-x-auto bg-[var(--ny-base)] px-4 py-2">
            <Chip active={categoryId === null} onClick={() => setCategoryId(null)}>All</Chip>
            {data.categories.map((category) => (
              <Chip key={category.id} active={categoryId === category.id} onClick={() => setCategoryId(category.id)}>
                {category.name}
              </Chip>
            ))}
          </div>

          {shownCategories.map((category) => (
            <section key={category.id} className="mb-6">
              <h2 className="mb-2 text-title font-extrabold">{category.name}</h2>
              <ul className="border-border bg-surface divide-border divide-y rounded-card border">
                {category.items.map((item) => {
                  const qty = cart[item.id] ?? 0;
                  return (
                    <li key={item.id} className={cn('flex items-center gap-3 px-4 py-3.5', !item.isAvailable && 'opacity-55')}>
                      <div className="min-w-0 flex-1">
                        <p className="text-heading font-bold">{item.name}</p>
                        {item.nameNp && <p className="text-muted text-caption">{item.nameNp}</p>}
                        <p className="mt-0.5 font-mono text-body font-bold tabular-nums">{formatPaisa(item.pricePaisa)}</p>
                      </div>
                      {!item.isAvailable ? (
                        <span className="text-muted text-caption font-bold">Sold out</span>
                      ) : qty === 0 ? (
                        <button
                          type="button"
                          disabled={!data.isOpen}
                          onClick={() => setQty(item.id, 1)}
                          className="border-accent text-accent hover:bg-accent inline-flex h-10 items-center gap-1.5 rounded-full border-2 px-4 text-body font-extrabold transition-colors hover:text-white disabled:opacity-40"
                        >
                          <Plus size={16} aria-hidden /> Add
                        </button>
                      ) : (
                        <Stepper value={qty} onChange={(next) => setQty(item.id, next)} label={item.name} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          <HoursList data={data} />
        </div>

        {/* Basket and checkout */}
        <aside className={cn('lg:block', checkout ? 'block' : 'hidden')}>
          <div className="border-border bg-surface shadow-card flex flex-col gap-4 rounded-card border p-5 lg:sticky lg:top-4">
            <h2 className="text-title font-extrabold">Your order</h2>
            {lines.length === 0 ? (
              <p className="text-muted text-body">Your basket is empty. Tap “Add” on a dish.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {lines.map(({ item, quantity }) => (
                  <li key={item.id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-body font-semibold">{item.name}</span>
                    <Stepper small value={quantity} onChange={(next) => setQty(item.id, next)} label={item.name} />
                    <span className="w-20 text-right font-mono text-body tabular-nums">{formatPaisa(item.pricePaisa * quantity)}</span>
                  </li>
                ))}
              </ul>
            )}

            {fulfilment === 'DELIVERY' && (
              <div className="flex flex-col gap-2">
                <p className="text-text-3 text-caption font-bold">Delivery address</p>
                <PlaceSearch
                  near={data.store}
                  placeholder="Search your street or area"
                  onSelect={(placeFound) => {
                    setPoint({ lat: placeFound.lat, lng: placeFound.lng });
                    setAddress(placeFound.label);
                  }}
                  stacked
                />
                <DeliveryMap
                  point={point}
                  store={data.store}
                  radiiKm={data.deliveryTiers.length > 0 ? [maxKm] : []}
                  onPick={(next) => {
                    setPoint(next);
                    void reverseGeocode(next).then((label) => label !== null && setAddress(label));
                  }}
                  height={220}
                />
                <p className="text-muted-2 text-caption">Tap the map or drag the green pin to your exact door.</p>
                <input
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="House no., street, landmark"
                  aria-label="Address details"
                  className="border-border-3 bg-field h-11 rounded-control border px-3 text-body outline-none focus:border-accent-hover"
                />
                {distanceKm !== null && (
                  <p className={cn('text-body font-semibold', tier ? 'text-ok-fg' : 'text-danger-fg')}>
                    <MapPin size={14} className="mr-1 inline" aria-hidden />
                    {distanceKm.toFixed(1)} km away · {tier ? (tier.feePaisa === 0 ? 'free delivery' : `delivery ${formatPaisa(tier.feePaisa)}`) : `outside our ${String(maxKm)} km area`}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" aria-label="Your name" autoComplete="name" className="border-border-3 bg-field h-11 rounded-control border px-3 text-body outline-none focus:border-accent-hover" />
              <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone number" aria-label="Phone number" inputMode="tel" autoComplete="tel" className="border-border-3 bg-field h-11 rounded-control border px-3 text-body outline-none focus:border-accent-hover" />
              <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} placeholder="Note for the kitchen (optional)" aria-label="Note" className="border-border-3 bg-field min-h-16 rounded-control border px-3 py-2 text-body outline-none focus:border-accent-hover" />
            </div>
            {data.checkoutNote && <p className="bg-accent-soft text-accent-hover rounded-control px-3 py-2 text-caption font-semibold">{data.checkoutNote}</p>}

            <div className="border-border flex flex-col gap-1 border-t pt-3 text-body">
              <div className="text-muted flex justify-between"><span>Items</span><span className="font-mono tabular-nums">{formatPaisa(subtotal)}</span></div>
              {fulfilment === 'DELIVERY' && (
                <div className="text-muted flex justify-between"><span>Delivery</span><span className="font-mono tabular-nums">{tier ? (fee === 0 ? 'Free' : formatPaisa(fee)) : '—'}</span></div>
              )}
              <div className="flex justify-between pt-1 text-title font-extrabold"><span>Total</span><span className="font-mono tabular-nums">{formatPaisa(total)}</span></div>
              <p className="text-muted-2 text-caption">Pay cash on {fulfilment === 'DELIVERY' ? 'delivery' : 'pickup'}.</p>
            </div>

            {place.error && <p className="text-danger-fg bg-danger/8 rounded-control px-3 py-2 text-body font-semibold">{place.error.message}</p>}
            {problems.length > 0 && lines.length > 0 && <p className="text-muted text-caption">{problems[0]}</p>}
            <button
              type="button"
              disabled={!data.isOpen || problems.length > 0 || place.isPending}
              onClick={() =>
                place.mutate({
                  workspace,
                  fulfilment,
                  customerName: name.trim(),
                  customerPhone: phone.trim(),
                  ...(fulfilment === 'DELIVERY' && point ? { deliveryAddress: address.trim() || 'Pinned on map', deliveryLat: point.lat, deliveryLng: point.lng } : {}),
                  ...(note.trim() ? { note: note.trim() } : {}),
                  lines: lines.map((line) => ({ menuItemId: line.item.id, quantity: line.quantity })),
                })
              }
              className="bg-accent hover:bg-accent-hover inline-flex h-13 items-center justify-center gap-2 rounded-control text-heading font-extrabold text-white disabled:opacity-45"
            >
              {place.isPending && <Loader2 size={18} className="animate-spin" />}
              Place order · {formatPaisa(total)}
            </button>
          </div>
        </aside>
      </div>

      {/* Mobile basket bar */}
      {count > 0 && !checkout && (
        <div className="fixed inset-x-0 bottom-0 z-20 p-3 lg:hidden">
          <button
            type="button"
            onClick={() => {
              setCheckout(true);
              setTimeout(() => document.querySelector('aside')?.scrollIntoView({ behavior: 'smooth' }), 50);
            }}
            className="bg-accent shadow-overlay flex h-14 w-full items-center gap-3 rounded-card px-5 text-white"
          >
            <ShoppingBag size={20} aria-hidden />
            <span className="flex-1 text-left text-heading font-extrabold">{count} item{count === 1 ? '' : 's'} · Checkout</span>
            <span className="font-mono text-heading font-extrabold tabular-nums">{formatPaisa(subtotal)}</span>
          </button>
        </div>
      )}
    </div>
  );
}

// --- after placing ----------------------------------------------------------------------

function OrderStatus({ token, onNewOrder }: { token: string; onNewOrder: () => void }): JSX.Element {
  const status = useQuery({
    queryKey: ['public-online-order', token],
    queryFn: () => apiClient.getPublic<PublicOnlineOrderStatus>(`/public/online/order?token=${encodeURIComponent(token)}`),
    refetchInterval: (query) => (query.state.data?.status === 'PENDING' ? 8_000 : false),
  });
  if (status.isPending) return <Centered><Loader2 className="text-muted animate-spin" /></Centered>;
  const order = status.data;
  if (!order) return <Message icon={XCircle} title="Order not found" body="We could not find that order. Please call the restaurant." />;

  const view = {
    PENDING: { icon: Clock, tone: 'text-warn-fg bg-warn/12', title: 'Waiting for the restaurant', body: 'Your order has been sent. This page updates by itself when the restaurant accepts it.' },
    ACCEPTED: {
      icon: CheckCircle2,
      tone: 'text-ok-fg bg-ok/12',
      title: 'Order accepted!',
      body: order.fulfilment === 'DELIVERY' ? 'The kitchen is cooking. Keep your phone nearby for the rider.' : 'The kitchen is cooking. Come to the counter and give your order number.',
    },
    DECLINED: { icon: XCircle, tone: 'text-danger-fg bg-danger/10', title: 'Sorry, the restaurant declined', body: order.declineReason ?? 'Please call the restaurant.' },
  }[order.status];
  const Icon = view.icon;

  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <span className={cn('mx-auto grid size-20 place-items-center rounded-full', view.tone)}>
        <Icon size={40} aria-hidden />
      </span>
      <p className="text-muted mt-5 text-body font-semibold">{order.restaurantName}</p>
      <h1 className="mt-1 text-display font-extrabold">{view.title}</h1>
      <p className="text-muted mx-auto mt-2 max-w-sm text-body">{view.body}</p>
      <div className="border-border bg-surface mt-6 rounded-card border p-5">
        <p className="text-muted text-caption font-bold tracking-wide uppercase">Order number</p>
        <p className="font-mono text-[2.5rem] leading-tight font-extrabold">#{String(order.number).padStart(4, '0')}</p>
        <p className="text-muted mt-1 text-body">
          {order.fulfilment === 'DELIVERY' ? 'Delivery' : 'Pickup'} · {formatPaisa(order.totalPaisa)} · pay cash
        </p>
      </div>
      <a href={`tel:${order.restaurantPhone}`} className="text-accent mt-5 inline-flex items-center gap-1.5 text-body font-bold">
        <Phone size={15} aria-hidden /> Call {order.restaurantPhone}
      </a>
      <div>
        <button type="button" onClick={onNewOrder} className="text-muted mt-6 text-body font-bold underline underline-offset-2">
          Start a new order
        </button>
      </div>
    </div>
  );
}

// --- bits ---------------------------------------------------------------------------------

function HoursList({ data }: { data: PublicOnlineResponse }): JSX.Element | null {
  if (data.hours.length === 0) return null;
  return (
    <section className="border-border bg-surface mt-4 rounded-card border p-4">
      <h2 className="mb-2 flex items-center gap-2 text-heading font-extrabold"><Clock size={17} aria-hidden /> Ordering hours</h2>
      <ul className="grid max-w-md grid-cols-1 gap-1 text-body">
        {[1, 2, 3, 4, 5, 6, 0].map((day) => {
          const windows = data.hours.filter((window) => window.day === day);
          return (
            <li key={day} className="flex justify-between gap-3">
              <span className="text-muted">{DAYS[day]}</span>
              <span className="font-mono tabular-nums">{windows.length === 0 ? 'Closed' : windows.map((window) => `${window.open}–${window.close}`).join(', ')}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ModeButton({ active, onClick, icon: Icon, title, note }: { active: boolean; onClick: () => void; icon: typeof Bike; title: string; note: string }): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn('flex items-center gap-3 rounded-[calc(var(--radius-control)-2px)] px-3 py-2.5 text-left transition-colors', active ? 'bg-surface shadow-card' : 'hover:bg-surface/60')}
    >
      <Icon size={22} aria-hidden className={active ? 'text-accent' : 'text-muted'} />
      <span>
        <span className="block text-heading font-extrabold">{title}</span>
        <span className="text-muted block text-caption">{note}</span>
      </span>
    </button>
  );
}

function Stepper({ value, onChange, label, small = false }: { value: number; onChange: (value: number) => void; label: string; small?: boolean }): JSX.Element {
  const size = small ? 'size-8' : 'size-10';
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label={`One less ${label}`} onClick={() => onChange(value - 1)} className={cn('border-border-2 grid place-items-center rounded-full border', size)}>
        <Minus size={small ? 14 : 16} />
      </button>
      <span className={cn('text-center font-mono font-extrabold tabular-nums', small ? 'w-6 text-body' : 'w-7 text-heading')}>{value}</span>
      <button type="button" aria-label={`One more ${label}`} onClick={() => onChange(value + 1)} className={cn('bg-accent grid place-items-center rounded-full text-white', size)}>
        <Plus size={small ? 14 : 16} />
      </button>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('h-9 shrink-0 rounded-full border px-4 text-body font-semibold whitespace-nowrap', active ? 'border-accent bg-accent text-white' : 'border-border-2 bg-surface')}
    >
      {children}
    </button>
  );
}

function Centered({ children }: { children: ReactNode }): JSX.Element {
  return <div className="grid min-h-64 place-items-center">{children}</div>;
}

function Message({ icon: Icon, title, body }: { icon: typeof XCircle; title: string; body: string }): JSX.Element {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <Icon size={40} className="text-muted mx-auto" aria-hidden />
      <h1 className="mt-4 text-title font-extrabold">{title}</h1>
      <p className="text-muted mt-2 text-body">{body}</p>
    </div>
  );
}

function haversineKm(a: LatLng, b: LatLng): number {
  const rad = (deg: number): number => (deg * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function tierFor(tiers: readonly DeliveryTier[], km: number): DeliveryTier | null {
  return [...tiers].sort((a, b) => a.upToKm - b.upToKm).find((tier) => km <= tier.upToKm) ?? null;
}
