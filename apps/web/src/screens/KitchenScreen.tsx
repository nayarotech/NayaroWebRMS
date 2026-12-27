import { DEFAULT_NEW_TICKET_ALERT_MINUTES, hasServicePermission } from '@nayaro/shared';
import { useCallback, useEffect, useState, type CSSProperties, type JSX } from 'react';
import type { KitchenTicket, KotStatus } from '@nayaro/shared';
import { ApiRequestError } from '@/services/apiClient';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { Button } from '@/components/ui/Button';
import { ServedRow, TicketCard } from '@/features/kitchen/components/TicketCard';
import { readStorage, writeStorage } from '@/lib/storage';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { setSoundOn, useNotifications } from '@/features/notifications/notificationStore';
import {
  useKitchenRealtime,
  useKitchenTickets,
  useKotTransitions,
  useNow,
  type KotTransitions,
} from '@/features/kitchen/hooks/useKitchen';
import { Page } from '@/components/layout/Page';
import { Bell, BellRing, CheckCheck, Flame, Inbox, Maximize2, Minimize2, Moon, Sun, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LoadingState } from '@/components/ui/States';

/**
 * The kitchen display.
 *
 * Three lanes in the order work moves through them, plus a narrow Served lane, and a ticket carries at
 * most one button: the single legal next step. The screen embodies the state
 * machine rather than describing it, so there is no way to express an illegal
 * move - which is why there is no status dropdown anywhere on it.
 *
 * Authorized staff can work this board on the till or on their own phone.
 * This also supports a restaurant with only one computer.
 */
const LANES: ReadonlyArray<{ status: KotStatus; title: string; empty: string }> = [
  { status: 'NEW', title: 'New', empty: 'Nothing waiting.' },
  { status: 'PREPARING', title: 'Preparing', empty: 'Nothing on the stove.' },
  { status: 'READY', title: 'Ready', empty: 'Nothing waiting to go out.' },
];

const IMMERSIVE_KEY = 'nayaro.kitchen.immersive';
const DARK_KEY = 'nayaro.kitchen.dark';

export function KitchenScreen(): JSX.Element {
  const { staff } = useAuth();
  const tickets = useKitchenTickets();
  const transitions = useKotTransitions();
  useKitchenRealtime();
  // One clock for the whole board rather than one per card.
  const now = useNow();

  const canCook = staff !== null && hasServicePermission(staff, 'MANAGE_KITCHEN');
  const [immersive, setImmersive] = useState(() => readStorage(IMMERSIVE_KEY) === 'true');
  const [dark, setDark] = useState(() => readStorage(DARK_KEY) === 'true');
  const [phoneLane, setPhoneLane] = useState<KotStatus>('NEW');
  const toggleImmersive = useCallback(() => {
    setImmersive((value) => {
      writeStorage(IMMERSIVE_KEY, String(!value));
      return !value;
    });
  }, []);
  const toggleDark = useCallback(() => {
    setDark((value) => {
      writeStorage(DARK_KEY, String(!value));
      return !value;
    });
  }, []);
  useEffect(() => {
    if (!immersive) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') toggleImmersive();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [immersive, toggleImmersive]);

  /*
   * Alarms come from the app-wide notifications (the kitchen hears new
   * tickets; the floor hears food ready). The board only offers the sound
   * switch prominently, because a silent kitchen tablet is the costly case.
   */
  const { soundOn, soundReady } = useNotifications();

  if (tickets.isPending) {
    return (
      <Page>
        <LoadingState label="Loading the kitchen board…" />
      </Page>
    );
  }

  if (tickets.isError && tickets.data === undefined) {
    const forbidden = tickets.error instanceof ApiRequestError && tickets.error.status === 403;
    return (
      <Page>
        <div className="border-border bg-surface rounded-card border px-8 py-12 text-center">
          <h2 className="text-[18px] font-bold tracking-tight">
            {forbidden
              ? 'The kitchen board is not part of your role'
              : 'Could not load the kitchen board'}
          </h2>
          <p className="text-muted mt-2 text-[14px] leading-relaxed">
            {tickets.error instanceof ApiRequestError && tickets.error.kind === 'http'
              ? tickets.error.message
              : 'Nayaro RMS could not be reached. Check your internet connection and try again.'}
          </p>
        </div>
      </Page>
    );
  }

  const all = tickets.data?.tickets ?? [];
  // A failed background refetch leaves stale data in place while `isSuccess`
  // stays true. On a kitchen screen that is the dangerous case, so it is said
  // out loud rather than left to look live.
  const isStale = tickets.errorUpdatedAt > tickets.dataUpdatedAt;

  const lane = (status: KotStatus): KitchenTicket[] => all.filter((ticket) => ticket.status === status);
  const served = lane('SERVED');
  const alertMinutes = tickets.data?.newTicketAlertMinutes ?? DEFAULT_NEW_TICKET_ALERT_MINUTES;

  /*
   * Light by default: the board is read under kitchen lighting, and warm white
   * with charcoal type carries furthest. A wall screen in a dim pass can switch
   * to the dark board; the choice is kept per device. Immersive mode covers
   * the app's rail and header so the tickets get the whole screen.
   */
  return (
    <div
      data-theme={dark ? 'dark' : undefined}
      className={cn(
        'bg-base text-text flex flex-col',
        immersive ? 'fixed inset-0 z-40 overflow-hidden' : 'min-h-full',
      )}
    >
      <div className="border-border bg-surface flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2.5 sm:px-5">
        <h1 className={cn('text-[20px] leading-none font-bold tracking-[-0.02em]', !immersive && 'sr-only')}>Kitchen</h1>
        <p className="font-serial text-muted text-[15px] font-semibold" aria-label="Current time">
          {new Date(now).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
        </p>
        <p className="text-muted text-[14px]">
          {all.length - served.length === 0
            ? 'No tickets waiting.'
            : `${String(all.length - served.length)} open ${all.length - served.length === 1 ? 'ticket' : 'tickets'}`}
          {!canCook && ' · the kitchen moves tickets; this screen watches them'}
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {transitions.notice !== null && (
            <p
              role="status"
              className="border-warn/50 bg-warn/12 text-warn-fg rounded-control border px-3 py-1.5 text-[13px] font-medium"
            >
              {transitions.notice}
              <button type="button" onClick={transitions.dismissNotice} className="ml-2 underline underline-offset-2">
                Dismiss
              </button>
            </p>
          )}
          {isStale && (
            <span
              role="status"
              className="text-warn-fg border-warn/50 bg-warn/12 flex items-center gap-1.5 rounded-control border px-3 py-1.5 text-[13px] font-semibold"
            >
              <WifiOff size={15} aria-hidden />
              Not live — reconnecting
            </span>
          )}
          {/* Browsers refuse to play sound until the page has been interacted with. */}
          {(!soundOn || !soundReady) && (
            <Button
              variant="secondary"
              icon={Bell}
              onClick={() => {
                setSoundOn(true);
              }}
            >
              {soundOn ? 'Tap to allow sound' : 'Turn on sound'}
            </Button>
          )}
          {/* Full screen covers the app header, so the bell comes along. */}
          {immersive && <NotificationBell />}
          <Button
            variant="ghost"
            iconOnly
            icon={dark ? Sun : Moon}
            aria-label={dark ? 'Use the light board' : 'Use the dark board'}
            title={dark ? 'Light board' : 'Dark board'}
            onClick={toggleDark}
          />
          <Button
            variant="secondary"
            icon={immersive ? Minimize2 : Maximize2}
            onClick={toggleImmersive}
            aria-pressed={immersive}
          >
            {immersive ? 'Exit full screen' : 'Full screen'}
          </Button>
        </div>
      </div>

      <div role="group" aria-label="Kitchen lanes" className="border-border bg-surface sticky top-0 z-10 grid grid-cols-3 border-b md:hidden">
        {LANES.map((column) => <button key={column.status} type="button" aria-pressed={phoneLane === column.status} onClick={() => setPhoneLane(column.status)} className={cn('min-h-11 px-2 text-[13px] font-semibold', phoneLane === column.status ? 'bg-selected text-on-selected' : 'text-muted')}>
          {column.title} · {lane(column.status).length}
        </button>)}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        {LANES.map((column) => (
          <Lane
            key={column.status}
            status={column.status}
            title={column.title}
            empty={column.empty}
            tickets={lane(column.status)}
            now={now}
            fetchedAt={tickets.dataUpdatedAt}
            alertMinutes={alertMinutes}
            phoneActive={phoneLane === column.status}
            {...(canCook ? { transitions } : {})}
          />
        ))}
        <section aria-label="Served" className="border-border bg-surface-2 hidden min-h-0 w-60 shrink-0 flex-col border-l xl:flex">
          <h2 className="text-muted flex items-center gap-2 px-4 pt-3 pb-2 text-[14px] font-semibold">
            <CheckCheck size={16} aria-hidden /> Served <span className="text-text font-bold">{served.length}</span>
          </h2>
          {served.length === 0 ? (
            <p className="text-muted px-4 text-[13px]">Nothing served yet.</p>
          ) : (
            <ul className="min-h-0 flex-1 overflow-y-auto px-4">
              {served.map((ticket) => (
                <ServedRow key={ticket.id} ticket={ticket} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

const LANE_MARK: Record<KotStatus, { icon: typeof Bell; tone: string }> = {
  NEW: { icon: Inbox, tone: 'text-status-payment' },
  PREPARING: { icon: Flame, tone: 'text-status-preparing' },
  READY: { icon: BellRing, tone: 'text-status-ready' },
  SERVED: { icon: CheckCheck, tone: 'text-muted' },
  VOID: { icon: Inbox, tone: 'text-muted' },
};

function Lane({
  status,
  title,
  empty,
  tickets,
  now,
  fetchedAt,
  alertMinutes,
  transitions,
  phoneActive,
}: {
  status: KotStatus;
  title: string;
  empty: string;
  tickets: readonly KitchenTicket[];
  now: number;
  fetchedAt: number;
  alertMinutes: number;
  transitions?: KotTransitions;
  phoneActive: boolean;
}): JSX.Element {
  const Mark = LANE_MARK[status].icon;
  // A busy lane takes more of the screen; an empty one keeps enough to read its title.
  const weight = Math.max(1, Math.min(tickets.length, 3));
  return (
    <section
      aria-label={title}
      // Lanes share the width equally on tablets and lean toward the busiest from lg.
      style={{ '--lane-grow': weight } as CSSProperties}
      className={cn('border-border min-w-0 shrink-0 basis-auto flex-col md:flex md:grow lg:grow-(--lane-grow) border-b md:min-h-0 md:min-w-[220px] md:shrink md:basis-0 md:border-b-0 md:border-l md:first:border-l-0 lg:min-w-[270px]', phoneActive ? 'flex' : 'hidden')}
    >
      <h2 className="flex items-center gap-2 px-4 pt-3 pb-2 text-[15px] font-semibold">
        <Mark aria-hidden size={17} strokeWidth={2.4} className={LANE_MARK[status].tone} />
        {title}
        <span className="font-serial text-[15px] font-bold">{tickets.length}</span>
      </h2>
      <div className="min-h-0 flex-1 px-3 pb-3 md:overflow-y-auto">
        {tickets.length === 0 ? (
          <p className="border-border-3 text-muted rounded-card border border-dashed px-3 py-6 text-center text-[14px]">
            {empty}
          </p>
        ) : (
          // Cards flow into as many columns as the lane is wide: one on a tablet, two or three on a wall screen.
          <div className="columns-[250px] gap-3">
            {tickets.map((ticket) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                now={now}
                fetchedAt={fetchedAt}
                alertMinutes={alertMinutes}
                {...(transitions === undefined ? {} : { transitions })}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
