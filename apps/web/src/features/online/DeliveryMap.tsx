import { useEffect, useRef, type JSX } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { cn } from '@/lib/utils';

export interface LatLng {
  readonly lat: number;
  readonly lng: number;
}

/** Kathmandu: where the map opens before a location is set. */
const DEFAULT_CENTER: LatLng = { lat: 27.7172, lng: 85.324 };

/** HTML pins rather than Leaflet's image markers: no image files to bundle or allow in the CSP. */
function pin(color: string, label: string): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [30, 40],
    iconAnchor: [15, 38],
    html: `<div style="position:relative;width:30px;height:40px" aria-label="${label}">
      <svg viewBox="0 0 30 40" width="30" height="40"><path d="M15 0C6.7 0 0 6.6 0 14.8 0 26 15 40 15 40s15-14 15-25.2C30 6.6 23.3 0 15 0z" fill="${color}"/><circle cx="15" cy="15" r="6" fill="#fff"/></svg>
    </div>`,
  });
}

/**
 * The store (or the guest's address) on an OpenStreetMap map. Click anywhere or
 * drag the pin to move it. Each delivery tier is drawn as a circle around the
 * store, so the owner sees exactly which streets each fee covers.
 */
export function DeliveryMap({
  point,
  onPick,
  radiiKm = [],
  store,
  height = 360,
  className,
}: {
  /** The movable pin: the store in settings, the guest's address on the order page. */
  readonly point: LatLng | null;
  readonly onPick?: (point: LatLng) => void;
  /** Circles around `store` (or `point` when there is no separate store). */
  readonly radiiKm?: readonly number[];
  /** A fixed second pin, shown on the guest page. */
  readonly store?: LatLng | null;
  readonly height?: number;
  readonly className?: string;
}): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const storeMarker = useRef<L.Marker | null>(null);
  const circles = useRef<L.LayerGroup | null>(null);
  const fittedKey = useRef<string | null>(null);
  /** The delivery area last zoomed to; re-applied when the box is resized. */
  const fitRef = useRef<L.LatLngBounds | null>(null);
  const pickRef = useRef(onPick);
  useEffect(() => {
    pickRef.current = onPick;
  }, [onPick]);

  // Create the map once.
  useEffect(() => {
    if (box.current === null || map.current !== null) return;
    const start = point ?? store ?? DEFAULT_CENTER;
    // Wheel zoom stays off until the map is clicked, so scrolling the page never gets stuck zooming the map.
    const created = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView(
      [start.lat, start.lng],
      point !== null || store !== null ? 13 : 12,
    );
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(created);
    circles.current = L.layerGroup().addTo(created);
    created.on('click', (event: L.LeafletMouseEvent) => {
      created.scrollWheelZoom.enable();
      pickRef.current?.({ lat: event.latlng.lat, lng: event.latlng.lng });
    });
    created.on('mouseout', () => {
      created.scrollWheelZoom.disable();
    });
    // The box often gets its final size after the map is created (cards, tabs, grids).
    // Without this Leaflet keeps the first size: grey tiles and a wrong zoom.
    const container = box.current;
    const resize = new ResizeObserver(() => {
      created.invalidateSize();
      if (fitRef.current !== null) {
        created.fitBounds(fitRef.current, { padding: [16, 16], maxZoom: 15 });
      }
    });
    resize.observe(container);
    map.current = created;
    return () => {
      resize.disconnect();
      created.remove();
      map.current = null;
      marker.current = null;
      storeMarker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; later changes are applied below
  }, []);

  // The movable pin.
  useEffect(() => {
    const current = map.current;
    if (current === null) return;
    if (point === null) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (marker.current === null) {
      marker.current = L.marker([point.lat, point.lng], {
        draggable: onPick !== undefined,
        icon: pin(store ? '#16a34a' : '#1d4ed8', store ? 'Delivery address' : 'Store'),
        autoPan: true,
      }).addTo(current);
      marker.current.on('dragend', () => {
        const at = marker.current?.getLatLng();
        if (at) pickRef.current?.({ lat: at.lat, lng: at.lng });
      });
    } else {
      marker.current.setLatLng([point.lat, point.lng]);
    }
    if (!current.getBounds().contains([point.lat, point.lng])) current.panTo([point.lat, point.lng]);
  }, [point, onPick, store]);

  // The fixed store pin (guest page).
  useEffect(() => {
    const current = map.current;
    if (current === null) return;
    storeMarker.current?.remove();
    storeMarker.current = null;
    if (store) {
      storeMarker.current = L.marker([store.lat, store.lng], { icon: pin('#1d4ed8', 'Restaurant'), interactive: false }).addTo(current);
    }
  }, [store]);

  // Tier circles, largest first so the smaller ones stay clickable on top.
  useEffect(() => {
    const layer = circles.current;
    const current = map.current;
    if (layer === null || current === null) return;
    layer.clearLayers();
    const centre = store ?? point;
    if (centre === null) return;
    const sorted = [...radiiKm].filter((km) => km > 0).sort((a, b) => b - a);
    sorted.forEach((km, index) => {
      L.circle([centre.lat, centre.lng], {
        radius: km * 1000,
        color: '#1d4ed8',
        weight: index === 0 ? 2 : 1.5,
        dashArray: index === 0 ? undefined : '6 6',
        fillColor: '#1d4ed8',
        fillOpacity: 0.06,
        interactive: false,
      })
        .bindTooltip(`${String(km)} km`, { permanent: false })
        .addTo(layer);
    });
    // Zoom to the delivery area only when the tiers change, not every time the pin moves.
    const key = sorted.join(',');
    if (sorted[0] !== undefined && store === undefined && fittedKey.current !== key) {
      fittedKey.current = key;
      const bounds = L.latLng(centre.lat, centre.lng).toBounds(sorted[0] * 2000);
      fitRef.current = bounds;
      current.invalidateSize();
      current.fitBounds(bounds, { padding: [16, 16], maxZoom: 15 });
    }
  }, [radiiKm, point, store]);

  return (
    <div
      ref={box}
      style={{ height }}
      className={cn('border-border-2 isolate z-0 overflow-hidden rounded-control border', className)}
    />
  );
}
