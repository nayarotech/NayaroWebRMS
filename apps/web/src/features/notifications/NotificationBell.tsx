import { useEffect, useRef, useState, type JSX } from 'react';
import { useNavigate } from 'react-router';
import { Bell, BellRing, ChefHat, Globe, Volume2, VolumeX, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AppNotification, NotificationKind } from './notificationRules';
import {
  clearNotifications,
  dismissToast,
  markAllRead,
  markRead,
  setPanelOpen,
  setSoundOn,
  useNotifications,
} from './notificationStore';

const KIND_MARK: Record<NotificationKind, { icon: typeof Bell; tone: string }> = {
  KITCHEN_NEW: { icon: ChefHat, tone: 'text-status-payment bg-status-payment/12' },
  KITCHEN_VOID: { icon: XCircle, tone: 'text-danger bg-danger/10' },
  FOOD_READY: { icon: BellRing, tone: 'text-status-ready bg-status-ready/12' },
  ONLINE_ORDER: { icon: Globe, tone: 'text-accent-text bg-accent-soft' },
};

function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${String(minutes)} min ago`;
  return new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** The header bell: unread count, the list, and the sound switch. */
export function NotificationBell({ className }: { readonly className?: string }): JSX.Element {
  const { items, unread, soundOn, soundReady } = useNotifications();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPanelOpen(open);
    if (!open) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    const close = (event: MouseEvent | KeyboardEvent): void => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      clearInterval(timer);
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const go = (item: AppNotification): void => {
    markRead(item.id);
    setOpen(false);
    void navigate(item.href);
  };

  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread > 0 ? `Notifications, ${String(unread)} unread` : 'Notifications'}
        title="Notifications"
        onClick={() => {
          setNow(Date.now());
          setOpen((value) => !value);
        }}
        className="hover:bg-neutral-tint text-text relative grid size-10 place-items-center rounded-control"
      >
        {unread > 0 ? <BellRing size={19} aria-hidden /> : <Bell size={19} aria-hidden />}
        {unread > 0 && (
          <span className="bg-danger absolute top-1 right-1 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[11px] leading-none font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
        {!soundOn && (
          <span className="bg-surface border-border absolute right-0.5 bottom-0.5 grid size-[15px] place-items-center rounded-full border">
            <VolumeX size={9} aria-hidden className="text-muted" />
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="border-border bg-surface shadow-overlay animate-rise absolute right-0 z-50 mt-2 flex max-h-[min(560px,80dvh)] w-[min(380px,calc(100vw-24px))] flex-col rounded-card border"
        >
          <div className="flex items-center gap-2 px-4 pt-3 pb-2">
            <p className="text-body font-semibold">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-accent-text ml-auto text-caption font-semibold hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={soundOn}
            onClick={() => {
              setSoundOn(!soundOn);
            }}
            className="border-border hover:bg-neutral-tint mx-3 mb-2 flex items-center gap-3 rounded-control border px-3 py-2.5 text-left"
          >
            {soundOn ? (
              <Volume2 size={18} aria-hidden className="text-status-ready shrink-0" />
            ) : (
              <VolumeX size={18} aria-hidden className="text-muted shrink-0" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-caption font-semibold">Sound {soundOn ? 'on' : 'off'}</span>
              <span className="text-muted block text-[12px] leading-snug">
                {soundOn
                  ? soundReady
                    ? 'This device chimes for new alerts.'
                    : 'Tap anywhere on the page to let the browser play it.'
                  : 'Turn on to hear a chime on this device.'}
              </span>
            </span>
            <span
              aria-hidden
              className={cn(
                'relative h-5 w-9 shrink-0 rounded-full transition-colors',
                soundOn ? 'bg-status-ready' : 'bg-border-3',
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 size-4 rounded-full bg-white shadow transition-[left]',
                  soundOn ? 'left-[18px]' : 'left-0.5',
                )}
              />
            </span>
          </button>

          <div className="border-border min-h-0 flex-1 overflow-y-auto border-t">
            {items.length === 0 ? (
              <p className="text-muted px-4 py-8 text-center text-caption">
                Nothing yet. New tickets, ready food and online orders show up here.
              </p>
            ) : (
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <NotificationRow item={item} now={now} onOpen={go} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {items.length > 0 && (
            <div className="border-border border-t px-4 py-2 text-right">
              <button
                type="button"
                onClick={clearNotifications}
                className="text-muted hover:text-text text-caption font-medium"
              >
                Clear all
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function NotificationRow({
  item,
  now,
  onOpen,
}: {
  readonly item: AppNotification;
  readonly now: number;
  readonly onOpen: (item: AppNotification) => void;
}): JSX.Element {
  const Mark = KIND_MARK[item.kind];
  return (
    <button
      type="button"
      onClick={() => {
        onOpen(item);
      }}
      className={cn(
        'hover:bg-neutral-tint flex w-full items-start gap-3 px-4 py-3 text-left',
        !item.read && 'bg-accent-soft/50',
      )}
    >
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-full', Mark.tone)}>
        <Mark.icon size={16} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-caption', item.read ? 'font-medium' : 'font-semibold')}>
          {item.title}
        </span>
        <span className="text-muted block truncate text-[12px]">{item.body}</span>
        <span className="text-muted-3 block text-[11px]">{ago(item.at, now)}</span>
      </span>
      {!item.read && <span aria-label="Unread" className="bg-accent mt-1.5 size-2 shrink-0 rounded-full" />}
    </button>
  );
}

/** Pop-ups for alerts as they arrive, so nobody has to be watching the bell. */
export function NotificationToasts(): JSX.Element | null {
  const { toasts, panelOpen } = useNotifications();
  const navigate = useNavigate();
  if (toasts.length === 0 || panelOpen) return null;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed top-[calc(var(--spacing-topbar)+8px)] right-3 z-[60] flex w-[min(360px,calc(100vw-24px))] flex-col gap-2"
    >
      {toasts.map((item) => {
        const Mark = KIND_MARK[item.kind];
        return (
          <div
            key={item.id}
            role="status"
            className="border-border bg-surface shadow-overlay animate-rise pointer-events-auto flex items-start gap-3 rounded-card border p-3"
          >
            <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', Mark.tone)}>
              <Mark.icon size={18} aria-hidden />
            </span>
            <button
              type="button"
              onClick={() => {
                markRead(item.id);
                dismissToast(item.id);
                void navigate(item.href);
              }}
              className="min-w-0 flex-1 text-left"
            >
              <span className="block text-body font-semibold">{item.title}</span>
              <span className="text-muted block text-caption">{item.body}</span>
            </button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => {
                dismissToast(item.id);
              }}
              className="text-muted hover:text-text -m-1 p-1"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
