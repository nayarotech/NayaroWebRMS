import { useEffect, useId, useRef, useState, type JSX } from 'react';
import { Loader2, LocateFixed, MapPin, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { LatLng } from './DeliveryMap';

export interface PlaceResult extends LatLng {
  readonly label: string;
}

/**
 * Address search, from the browser straight to free OpenStreetMap geocoders;
 * nothing passes through Nayaro's server.
 *
 * - Photon (photon.komoot.io) is built for search-as-you-type, so it drives
 *   the suggestions while it is reachable.
 * - Nominatim (nominatim.openstreetmap.org) is the fallback. Its usage policy
 *   forbids per-keystroke autocomplete, so when Photon is down the box switches
 *   to "type, then press Enter": one request per search.
 */
const PHOTON = 'https://photon.komoot.io';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
/** Set after Photon fails once, so later searches go straight to the fallback. */
let photonDown = false;

async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  const relay = (): void => abort.abort();
  outer?.addEventListener('abort', relay);
  try {
    return await run(abort.signal);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', relay);
  }
}

async function nominatimSearch(term: string, near?: LatLng | null): Promise<PlaceResult[]> {
  const bias = near
    ? `&viewbox=${String(near.lng - 0.3)},${String(near.lat + 0.3)},${String(near.lng + 0.3)},${String(near.lat - 0.3)}`
    : '';
  const response = await fetch(`${NOMINATIM}/search?format=jsonv2&limit=6&q=${encodeURIComponent(term)}${bias}`);
  if (!response.ok) return [];
  const rows = (await response.json()) as { lat: string; lon: string; display_name: string }[];
  return rows.map((row) => ({ lat: Number(row.lat), lng: Number(row.lon), label: row.display_name }));
}

interface PhotonFeature {
  readonly geometry: { readonly coordinates: readonly [number, number] };
  readonly properties: Readonly<Record<string, string | undefined>>;
}

function labelFor(properties: PhotonFeature['properties']): string {
  const street = [properties['housenumber'], properties['street']].filter(Boolean).join(' ');
  const parts = [
    properties['name'],
    street.length > 0 && street !== properties['name'] ? street : undefined,
    properties['district'] ?? properties['locality'],
    properties['city'] ?? properties['county'],
    properties['country'],
  ].filter((part, index, all): part is string => typeof part === 'string' && part.length > 0 && all.indexOf(part) === index);
  return parts.join(', ');
}

async function photon(path: string, signal?: AbortSignal): Promise<PlaceResult[]> {
  const response = await withTimeout((inner) => fetch(`${PHOTON}${path}`, { signal: inner }), 4000, signal);
  if (!response.ok) throw new Error(`Photon ${String(response.status)}`);
  const body = (await response.json()) as { features?: PhotonFeature[] };
  return (body.features ?? []).map((feature) => ({
    lat: feature.geometry.coordinates[1],
    lng: feature.geometry.coordinates[0],
    label: labelFor(feature.properties),
  }));
}

/** Best-effort street name for a dropped pin; null when nothing is found. */
export async function reverseGeocode(point: LatLng): Promise<string | null> {
  if (!photonDown) {
    try {
      const [first] = await photon(`/reverse?lat=${String(point.lat)}&lon=${String(point.lng)}&limit=1`);
      if (first?.label) return first.label;
    } catch {
      photonDown = true;
    }
  }
  try {
    const response = await fetch(`${NOMINATIM}/reverse?format=jsonv2&zoom=17&lat=${String(point.lat)}&lon=${String(point.lng)}`);
    if (!response.ok) return null;
    const body = (await response.json()) as { display_name?: string };
    return body.display_name ?? null;
  } catch {
    return null;
  }
}

export function PlaceSearch({
  onSelect,
  near,
  placeholder = 'Search an address or place (e.g. Baneshwor, Kathmandu)',
  showLocate = true,
  stacked = false,
  className,
}: {
  readonly onSelect: (place: PlaceResult) => void;
  /** Ranks results close to this point first. */
  readonly near?: LatLng | null;
  readonly placeholder?: string;
  readonly showLocate?: boolean;
  /** Put the buttons under the box, for narrow columns. */
  readonly stacked?: boolean;
  readonly className?: string;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Photon unreachable: search on Enter via Nominatim instead of as-you-type. */
  const [manual, setManual] = useState(photonDown);
  const listId = useId();
  // Too short to search: show nothing rather than stale suggestions.
  const shown = query.trim().length < 3 ? [] : results;
  const wrap = useRef<HTMLDivElement>(null);

  // Debounced search-as-you-type. Keyed on the numbers, not the object, so a
  // parent re-render does not cancel the request in flight.
  const nearLat = near?.lat;
  const nearLng = near?.lng;
  useEffect(() => {
    const term = query.trim();
    if (term.length < 3 || manual) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      setBusy(true);
      const bias =
        nearLat !== undefined && nearLng !== undefined ? `&lat=${nearLat.toFixed(3)}&lon=${nearLng.toFixed(3)}` : '';
      photon(`/api/?q=${encodeURIComponent(term)}&limit=6${bias}`, abort.signal)
        .then((found) => {
          setResults(found.filter((place) => place.label.length > 0));
          setActive(0);
          setOpen(true);
        })
        .catch(() => {
          if (abort.signal.aborted) return;
          // Photon is down: switch this box to press-Enter search on Nominatim.
          photonDown = true;
          setManual(true);
        })
        .finally(() => {
          setBusy(false);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, nearLat, nearLng, manual]);

  const searchNow = (): void => {
    const term = query.trim();
    if (term.length < 3) return;
    setBusy(true);
    setError(null);
    nominatimSearch(term, nearLat !== undefined && nearLng !== undefined ? { lat: nearLat, lng: nearLng } : null)
      .then((found) => {
        setResults(found);
        setActive(0);
        setOpen(true);
        if (found.length === 0) setError('No places found. Try a nearby landmark, or tap the map.');
      })
      .catch(() => setError('Address search is not reachable right now. Tap the map to place the pin.'))
      .finally(() => setBusy(false));
  };

  // Close the list on an outside click.
  useEffect(() => {
    const close = (event: MouseEvent): void => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => {
      document.removeEventListener('mousedown', close);
    };
  }, []);

  const choose = (place: PlaceResult): void => {
    setQuery(place.label);
    setOpen(false);
    setError(null);
    onSelect(place);
  };

  const locate = (): void => {
    if (!('geolocation' in navigator)) {
      setError('This browser cannot share its location.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        void reverseGeocode(point).then((label) => {
          setLocating(false);
          choose({ ...point, label: label ?? 'My current location' });
        });
      },
      () => {
        setLocating(false);
        setError('Location permission was refused. Search for the address or tap the map instead.');
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div ref={wrap} className={cn('relative', className)}>
      <div className={cn('flex flex-col gap-2', !stacked && 'sm:flex-row')}>
        <label
          className={cn(
            'border-border-3 bg-field focus-within:border-accent-hover focus-within:ring-accent-hover/20 flex h-11 min-w-0 shrink-0 items-center gap-2 rounded-control border px-3 focus-within:ring-3',
            !stacked && 'sm:flex-1',
          )}
        >
          {busy ? <Loader2 size={17} className="text-muted-2 animate-spin" aria-hidden /> : <Search size={17} className="text-muted-2" aria-hidden />}
          <input
            type="search"
            role="combobox"
            aria-expanded={open && shown.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label="Search an address"
            value={query}
            placeholder={placeholder}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            onFocus={() => {
              if (shown.length > 0) setOpen(true);
            }}
            onKeyDown={(event) => {
              if (manual && event.key === 'Enter' && !(open && shown.length > 0)) {
                event.preventDefault();
                searchNow();
                return;
              }
              if (!open || shown.length === 0) return;
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((index) => Math.min(shown.length - 1, index + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((index) => Math.max(0, index - 1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const place = shown[active];
                if (place) choose(place);
              } else if (event.key === 'Escape') {
                setOpen(false);
              }
            }}
            className="text-body placeholder:text-placeholder h-full min-w-0 flex-1 bg-transparent outline-none"
          />
        </label>
        {manual && (
          <button
            type="button"
            onClick={searchNow}
            disabled={busy || query.trim().length < 3}
            className="bg-accent hover:bg-accent-hover inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-control px-4 text-body font-semibold text-white disabled:opacity-50"
          >
            <Search size={17} aria-hidden /> Search
          </button>
        )}
        {showLocate && (
          <button
            type="button"
            onClick={locate}
            disabled={locating}
            className="border-border-3 bg-surface text-text-2 hover:border-accent/50 hover:text-text inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-control border px-4 text-body font-semibold disabled:opacity-60"
          >
            {locating ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <LocateFixed size={17} aria-hidden />}
            Use my current location
          </button>
        )}
      </div>

      {open && shown.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="border-border bg-surface shadow-overlay absolute inset-x-0 top-12 z-[1000] max-h-72 overflow-y-auto rounded-control border py-1"
        >
          {shown.map((place, index) => (
            <li
              key={`${String(place.lat)},${String(place.lng)},${String(index)}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(place);
              }}
              onMouseEnter={() => {
                setActive(index);
              }}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-body',
                index === active ? 'bg-accent-soft text-text' : 'text-text-2',
              )}
            >
              <MapPin size={16} aria-hidden className="text-accent mt-0.5 shrink-0" />
              <span>{place.label}</span>
            </li>
          ))}
        </ul>
      )}
      {manual && error === null && <p className="text-muted-2 mt-1.5 text-caption">Type the address, then press Enter or Search.</p>}
      {error !== null && <p className="text-danger mt-1.5 text-caption">{error}</p>}
    </div>
  );
}
