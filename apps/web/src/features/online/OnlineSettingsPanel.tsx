import { useMemo, useState, type JSX, type ReactNode } from 'react';
import { Check, Copy, ExternalLink, MapPin, Plus, Search, Trash2 } from 'lucide-react';
import type { DeliveryTier, OnlineHoursWindow, OnlineMenuItemDto, OnlineSettingsDto } from '@nayaro/shared';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Input, Textarea } from '@/components/ui/Field';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { ApiRequestError } from '@/services/apiClient';
import { cn } from '@/lib/utils';
import { formatPaisa } from '@/lib/money';
import { DeliveryMap, type LatLng } from './DeliveryMap';
import { PlaceSearch, reverseGeocode } from './PlaceSearch';
import { useOnlineMenu, useOnlineSettings, useSaveOnlineSettings, useUpdateOnlineMenu } from './useOnline';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** Monday first, as a week reads on a wall calendar. */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export function OnlineSettingsPanel(): JSX.Element {
  const query = useOnlineSettings();
  const save = useSaveOnlineSettings();
  // Unsaved edits on top of the saved settings; null means "nothing changed".
  const [edits, setEdits] = useState<OnlineSettingsDto | null>(null);
  const [saved, setSaved] = useState(false);
  const draft = edits ?? query.data?.settings ?? null;

  if (query.isPending) return <LoadingState label="Loading online settings…" />;
  if (query.data === undefined || draft === null) {
    return (
      <Card>
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </Card>
    );
  }

  const base = query.data.settings;
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const set = <K extends keyof OnlineSettingsDto>(key: K, value: OnlineSettingsDto[K]): void => {
    setSaved(false);
    setEdits((current) => ({ ...(current ?? base), [key]: value }));
  };
  const link = `${window.location.origin}/order/${query.data.workspace}`;
  const error = save.error instanceof ApiRequestError ? save.error.message : save.error?.message;

  return (
    <div className="flex flex-col gap-5">
      <OrdersCard draft={draft} set={set} link={link} />
      <MenuCard />
      <HoursCard hours={draft.hours} onChange={(hours) => set('hours', hours)} timezone={query.data.timezone} />
      <DeliveryCard draft={draft} set={set} />

      {/* Sticky save bar: always reachable, and it says when there is something to save. */}
      <div className="border-border bg-surface/95 shadow-overlay sticky bottom-0 z-20 -mx-4 -mb-5 border-t backdrop-blur sm:-mx-6 lg:-mx-8 lg:-mb-7">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <p className="text-muted min-w-0 flex-1 text-body font-semibold">
            {error ? (
              <span className="text-danger-fg">{error}</span>
            ) : dirty ? (
              'You have unsaved changes.'
            ) : saved ? (
              <span className="text-ok-fg inline-flex items-center gap-1.5">
                <Check size={16} aria-hidden /> Saved
              </span>
            ) : (
              'Dish choices save straight away. Everything else saves with this button.'
            )}
          </p>
          {dirty && (
            <Button
              variant="ghost"
              onClick={() => {
                setEdits(null);
                save.reset();
              }}
            >
              Undo changes
            </Button>
          )}
          <Button
            size="lg"
            disabled={!dirty}
            loading={save.isPending}
            onClick={() => {
              save.mutate(draft, {
                onSuccess: () => {
                  setEdits(null);
                  setSaved(true);
                },
              });
            }}
          >
            Save changes
          </Button>
        </div>
      </div>
    </div>
  );
}

type Setter = <K extends keyof OnlineSettingsDto>(key: K, value: OnlineSettingsDto[K]) => void;

// --- 1. on/off and basics ----------------------------------------------------------

function OrdersCard({ draft, set, link }: { draft: OnlineSettingsDto; set: Setter; link: string }): JSX.Element {
  const [copied, setCopied] = useState(false);
  return (
    <Card>
      <CardHeader title="Online orders" description="Guests order from your website or a shared link, and you accept each order here." />
      <CardBody className="flex flex-col gap-1">
        <Switch
          label="Take orders online"
          hint="Turns your online ordering page on. Nothing is public until this is on."
          checked={draft.enabled}
          onChange={(value) => set('enabled', value)}
        />
        <Switch
          label="Pause new orders"
          hint="For a rush or a break. Guests see that ordering is paused."
          checked={draft.paused}
          onChange={(value) => set('paused', value)}
        />
        <Switch label="Pickup" hint="Guests collect the order from the restaurant." checked={draft.pickupEnabled} onChange={(value) => set('pickupEnabled', value)} />
        <Switch
          label="Delivery"
          hint="Only addresses inside the delivery area below can order delivery."
          checked={draft.deliveryEnabled}
          onChange={(value) => set('deliveryEnabled', value)}
        />
        {draft.deliveryEnabled && (draft.storeLat === null || draft.deliveryTiers.length === 0) && (
          <InlineAlert tone="warning" className="my-2">
            Set the store location and at least one delivery distance below, or delivery stays off for guests.
          </InlineAlert>
        )}
        <p className="text-muted-2 bg-surface-2 border-border my-2 rounded-control border px-3.5 py-2.5 text-body">
          Payment: guests pay cash when they pick up, or cash on delivery.
        </p>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input readOnly value={link} aria-label="Online ordering link" className="h-11 font-mono text-[0.8125rem]" />
          <Button
            variant="secondary"
            size="lg"
            icon={copied ? Check : Copy}
            onClick={() => {
              void navigator.clipboard.writeText(link).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              });
            }}
          >
            {copied ? 'Copied' : 'Copy link'}
          </Button>
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className="border-border-2 bg-surface text-text-2 hover:bg-surface-2 inline-flex h-12 items-center justify-center gap-2 rounded-control border px-5 text-[0.9375rem] font-semibold"
          >
            <ExternalLink size={17} aria-hidden /> Open ordering page
          </a>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <NumberField label="Pickup ready in (min)" value={draft.pickupPrepMinutes} onChange={(value) => set('pickupPrepMinutes', value)} />
          <NumberField label="Delivery arrives in (min)" value={draft.deliveryPrepMinutes} onChange={(value) => set('deliveryPrepMinutes', value)} />
          <NumberField
            label="Minimum order (Rs)"
            value={draft.minOrderPaisa / 100}
            onChange={(value) => set('minOrderPaisa', Math.round(value * 100))}
          />
        </div>
        <label className="mt-4 flex flex-col gap-1.5">
          <span className="text-text-3 text-caption font-bold">Note shown at checkout (optional)</span>
          <Textarea
            value={draft.checkoutNote ?? ''}
            maxLength={500}
            placeholder="e.g. Please keep your phone on. Our rider will call when nearby."
            onChange={(event) => set('checkoutNote', event.target.value.length === 0 ? null : event.target.value)}
          />
        </label>
      </CardBody>
    </Card>
  );
}

// --- 2. which dishes are online -----------------------------------------------------

function MenuCard(): JSX.Element {
  const menu = useOnlineMenu();
  const update = useUpdateOnlineMenu();
  const [search, setSearch] = useState('');

  const menuData = menu.data;
  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const map = new Map<string, { id: string; name: string; items: OnlineMenuItemDto[] }>();
    for (const item of menuData?.items ?? []) {
      if (term.length > 0 && !item.name.toLowerCase().includes(term)) continue;
      const group = map.get(item.categoryId) ?? { id: item.categoryId, name: item.category, items: [] };
      group.items.push(item);
      map.set(item.categoryId, group);
    }
    return [...map.values()];
  }, [menuData, search]);

  const all = menu.data?.items ?? [];
  const onlineCount = all.filter((item) => item.onlineEnabled).length;
  const toggle = (itemIds: string[], onlineEnabled: boolean): void => {
    if (itemIds.length > 0) update.mutate({ itemIds, onlineEnabled });
  };

  return (
    <Card>
      <CardHeader
        title="Online menu"
        description={
          menu.data === undefined
            ? 'Choose which dishes guests can order online.'
            : `${String(onlineCount)} of ${String(all.length)} dishes are shown online. Tick a dish to show it; untick to hide it.`
        }
        actions={
          <>
            <Button variant="secondary" size="sm" disabled={update.isPending} onClick={() => toggle(all.map((item) => item.id), true)}>
              Show all
            </Button>
            <Button variant="ghost" size="sm" disabled={update.isPending} onClick={() => toggle(all.map((item) => item.id), false)}>
              Hide all
            </Button>
          </>
        }
      />
      <CardBody>
        {menu.isPending ? (
          <LoadingState label="Loading dishes…" />
        ) : (
          <>
            <label className="border-border-3 bg-field focus-within:border-accent-hover mb-4 flex h-11 items-center gap-2 rounded-control border px-3 sm:max-w-sm">
              <Search size={17} aria-hidden className="text-muted-2" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find a dish…"
                aria-label="Find a dish"
                className="text-body h-full flex-1 bg-transparent outline-none"
              />
            </label>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {groups.map((group) => {
                const shown = group.items.filter((item) => item.onlineEnabled).length;
                return (
                  <section key={group.id} className="border-border rounded-control border">
                    <header className="bg-surface-2 border-border flex items-center gap-3 border-b px-4 py-2.5">
                      <p className="flex-1 text-body font-extrabold">
                        {group.name}
                        <span className="text-muted-2 ml-2 text-caption font-semibold">
                          {shown}/{group.items.length} online
                        </span>
                      </p>
                      <button
                        type="button"
                        className="text-accent text-caption font-bold hover:underline"
                        onClick={() => toggle(group.items.map((item) => item.id), shown !== group.items.length)}
                      >
                        {shown === group.items.length ? 'Hide all' : 'Show all'}
                      </button>
                    </header>
                    <ul>
                      {group.items.map((item) => (
                        <li key={item.id} className="border-border border-b last:border-b-0">
                          <label className="hover:bg-surface-2 flex cursor-pointer items-center gap-3 px-4 py-3">
                            <input
                              type="checkbox"
                              checked={item.onlineEnabled}
                              onChange={(event) => toggle([item.id], event.target.checked)}
                              className="accent-accent size-5 shrink-0"
                            />
                            <span className={cn('min-w-0 flex-1 text-body font-semibold', !item.onlineEnabled && 'text-muted-2')}>
                              {item.name}
                              {!item.isAvailable && <span className="text-warn-fg ml-2 text-caption font-bold">Sold out today</span>}
                            </span>
                            <span className="text-muted font-mono text-body tabular-nums">{formatPaisa(item.pricePaisa)}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
            {groups.length === 0 && <p className="text-muted py-6 text-center text-body">No dishes match.</p>}
          </>
        )}
      </CardBody>
    </Card>
  );
}

// --- 3. ordering hours ---------------------------------------------------------------

function HoursCard({
  hours,
  onChange,
  timezone,
}: {
  hours: readonly OnlineHoursWindow[];
  onChange: (hours: OnlineHoursWindow[]) => void;
  timezone: string;
}): JSX.Element {
  const update = (index: number, patch: Partial<OnlineHoursWindow>): void => {
    onChange(hours.map((window, i) => (i === index ? { ...window, ...patch } : window)));
  };
  const copyToAll = (day: number): void => {
    const source = hours.filter((window) => window.day === day);
    onChange([0, 1, 2, 3, 4, 5, 6].flatMap((d) => source.map((window) => ({ ...window, day: d }))));
  };

  return (
    <Card>
      <CardHeader
        title="Ordering hours"
        description={`When guests can order online. Times are in ${timezone}. Use 24:00 for midnight. A day with no hours is closed.`}
      />
      <CardBody className="flex flex-col">
        {DAY_ORDER.map((day) => {
          const windows = hours.map((window, index) => ({ window, index })).filter(({ window }) => window.day === day);
          return (
            <div key={day} className="border-border flex flex-wrap items-center gap-3 border-b py-3 last:border-b-0">
              <span className="w-12 text-heading font-extrabold">{DAYS[day]}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {windows.length === 0 ? (
                  <span className="text-muted-2 text-body font-semibold">Closed</span>
                ) : (
                  windows.map(({ window, index }) => (
                    <div key={index} className="flex flex-wrap items-center gap-2">
                      <TimeInput value={window.open} onChange={(open) => update(index, { open })} label={`${DAYS[day]} opens`} />
                      <span className="text-muted">to</span>
                      <TimeInput value={window.close} onChange={(close) => update(index, { close })} label={`${DAYS[day]} closes`} allowMidnight />
                      <button
                        type="button"
                        onClick={() => onChange(hours.filter((_, i) => i !== index))}
                        className="text-muted hover:text-danger ml-1 text-caption font-bold"
                      >
                        Remove
                      </button>
                    </div>
                  ))
                )}
              </div>
              <div className="flex items-center gap-3">
                {windows.length > 0 && (
                  <button type="button" onClick={() => copyToAll(day)} className="text-muted hover:text-text text-caption font-bold">
                    Copy to every day
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onChange([...hours, { day, open: windows.length === 0 ? '10:00' : '17:00', close: windows.length === 0 ? '22:00' : '22:00' }])}
                  className="text-accent inline-flex items-center gap-1 text-body font-bold hover:underline"
                >
                  <Plus size={15} aria-hidden /> Add hours
                </button>
              </div>
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}

function TimeInput({ value, onChange, label, allowMidnight = false }: { value: string; onChange: (value: string) => void; label: string; allowMidnight?: boolean }): JSX.Element {
  // Local text only while typing; otherwise show the saved value.
  const [editing, setEditing] = useState<string | null>(null);
  const text = editing ?? value;
  const valid = (input: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(input) || (allowMidnight && input === '24:00');
  return (
    <input
      aria-label={label}
      value={text}
      inputMode="numeric"
      maxLength={5}
      placeholder="HH:MM"
      onFocus={() => setEditing(value)}
      onChange={(event) => {
        const next = event.target.value.replace(/[^\d:]/g, '');
        setEditing(next);
        if (valid(next)) onChange(next);
      }}
      onBlur={() => setEditing(null)}
      className={cn(
        'border-border-3 bg-field h-11 w-24 rounded-control border text-center font-mono text-heading tabular-nums outline-none',
        'focus:border-accent-hover focus:ring-accent-hover/20 focus:ring-3',
        !valid(text) && 'border-danger',
      )}
    />
  );
}

// --- 4. delivery area and prices ------------------------------------------------------

function DeliveryCard({ draft, set }: { draft: OnlineSettingsDto; set: Setter }): JSX.Element {
  const point = draft.storeLat !== null && draft.storeLng !== null ? { lat: draft.storeLat, lng: draft.storeLng } : null;
  const tiers = draft.deliveryTiers;
  const maxKm = tiers.reduce((max, tier) => Math.max(max, tier.upToKm), 0);
  const radii = useMemo(() => tiers.map((tier) => tier.upToKm), [tiers]);

  const moveStore = (next: LatLng, label?: string | null): void => {
    set('storeLat', Number(next.lat.toFixed(6)));
    set('storeLng', Number(next.lng.toFixed(6)));
    if (label !== undefined) {
      set('storeAddress', label);
    } else {
      void reverseGeocode(next).then((found) => {
        if (found !== null) set('storeAddress', found);
      });
    }
  };
  const setTier = (index: number, patch: Partial<DeliveryTier>): void => {
    set('deliveryTiers', tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)));
  };
  const addTier = (): void => {
    const last = tiers.at(-1);
    set('deliveryTiers', [...tiers, { upToKm: last ? last.upToKm + 5 : 5, feePaisa: last ? last.feePaisa + 5000 : 5000, minOrderPaisa: 0 }]);
  };

  return (
    <Card>
      <CardHeader title="Delivery area and price" description="Set where the restaurant is, how far you deliver, and what each distance costs." />
      <CardBody className="grid grid-cols-1 gap-6 xl:grid-cols-[1.25fr_1fr]">
        <div className="flex min-w-0 flex-col gap-3">
          <PlaceSearch near={point} onSelect={(place) => moveStore(place, place.label)} />
          <p className="text-muted-2 text-caption">Pick a suggestion, use your current location, or click the map / drag the pin to the exact door.</p>
          <DeliveryMap point={point} onPick={(next) => moveStore(next)} radiiKm={radii} height={420} />
          <p className="text-muted flex items-start gap-1.5 text-body">
            <MapPin size={16} aria-hidden className="text-accent mt-0.5 shrink-0" />
            {draft.storeAddress ?? (point ? 'Pin placed on the map.' : 'No store location yet.')}
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <ReadOnly label="Latitude" value={draft.storeLat?.toFixed(6) ?? '—'} />
            <ReadOnly label="Longitude" value={draft.storeLng?.toFixed(6) ?? '—'} />
          </div>

          <div className="bg-accent-soft border-accent/20 flex items-baseline justify-between rounded-control border px-4 py-3">
            <span className="text-body font-bold">Furthest you deliver</span>
            <span className="font-mono text-[1.75rem] leading-9 font-extrabold tabular-nums">{maxKm > 0 ? `${String(maxKm)} km` : '—'}</span>
          </div>

          <div>
            <p className="text-text-3 mb-2 text-caption font-bold">Delivery price by distance</p>
            {tiers.length === 0 ? (
              <p className="text-muted bg-surface-2 border-border rounded-control border px-4 py-4 text-body">
                No distances yet. Add one, e.g. “up to 3 km: Rs 50”.
              </p>
            ) : (
              <div className="border-border overflow-hidden rounded-control border">
                <div className="bg-surface-2 border-border text-muted grid grid-cols-[1fr_1fr_1fr_auto] gap-2 border-b px-3 py-2 text-caption font-bold">
                  <span>Up to (km)</span>
                  <span>Fee (Rs)</span>
                  <span>Min. order (Rs)</span>
                  <span className="w-8" />
                </div>
                {tiers.map((tier, index) => (
                  <div key={index} className="border-border grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2 border-b px-3 py-2 last:border-b-0">
                    <SmallNumber value={tier.upToKm} step={0.5} onChange={(value) => setTier(index, { upToKm: value })} label="Up to km" />
                    <div>
                      <SmallNumber value={tier.feePaisa / 100} onChange={(value) => setTier(index, { feePaisa: Math.round(value * 100) })} label="Fee in rupees" />
                      {tier.feePaisa === 0 && <span className="text-ok-fg text-caption font-bold">Free</span>}
                    </div>
                    <SmallNumber value={tier.minOrderPaisa / 100} onChange={(value) => setTier(index, { minOrderPaisa: Math.round(value * 100) })} label="Minimum order in rupees" />
                    <button
                      type="button"
                      aria-label="Remove distance"
                      onClick={() => set('deliveryTiers', tiers.filter((_, i) => i !== index))}
                      className="text-muted hover:text-danger grid size-8 place-items-center"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button type="button" onClick={addTier} className="text-accent mt-2.5 inline-flex items-center gap-1 text-body font-bold hover:underline">
              <Plus size={15} aria-hidden /> Add distance
            </button>
          </div>

          {tiers.length > 0 && (
            <ul className="text-muted bg-surface-2 border-border flex flex-col gap-1 rounded-control border px-4 py-3 text-body">
              {[...tiers]
                .sort((a, b) => a.upToKm - b.upToKm)
                .map((tier, index, sorted) => (
                  <li key={index}>
                    {index === 0 ? '0' : String(sorted[index - 1]?.upToKm)}–{tier.upToKm} km:{' '}
                    <b className="text-text">{tier.feePaisa === 0 ? 'free delivery' : formatPaisa(tier.feePaisa)}</b>
                    {tier.minOrderPaisa > 0 && <> · min. order {formatPaisa(tier.minOrderPaisa)}</>}
                  </li>
                ))}
              <li className="text-muted-2 mt-1 text-caption">Further than {maxKm} km: delivery not offered (pickup still works). Distance is measured in a straight line.</li>
            </ul>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

// --- small controls ----------------------------------------------------------------------

function Switch({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }): JSX.Element {
  return (
    <div className="border-border/70 flex items-center gap-4 border-b py-3.5 last:border-b-0">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn(
          'inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors',
          checked ? 'border-accent bg-accent' : 'border-border-3 bg-neutral-tint',
        )}
      >
        <span className={cn('size-6 rounded-full bg-white shadow-sm transition-transform', checked ? 'translate-x-7' : 'translate-x-0.5')} />
      </button>
      <div className="min-w-0">
        <p className="text-heading font-bold">{label}</p>
        <p className="text-muted text-body">{hint}</p>
      </div>
    </div>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }): JSX.Element {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-text-3 text-caption font-bold">{label}</span>
      <Input
        type="number"
        min={0}
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => onChange(Math.max(0, Number(event.target.value) || 0))}
        className="h-11 text-heading tabular-nums"
      />
    </label>
  );
}

function SmallNumber({ value, onChange, label, step = 1 }: { value: number; onChange: (value: number) => void; label: string; step?: number }): JSX.Element {
  return (
    <Input
      type="number"
      min={0}
      step={step}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(Math.max(0, Number(event.target.value) || 0))}
      className="h-10 tabular-nums"
    />
  );
}

function ReadOnly({ label, value }: { label: string; value: ReactNode }): JSX.Element {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-text-3 text-caption font-bold">{label}</span>
      <span className="border-border-3 bg-surface-2 flex h-11 items-center rounded-control border px-3 font-mono text-body tabular-nums">{value}</span>
    </div>
  );
}
