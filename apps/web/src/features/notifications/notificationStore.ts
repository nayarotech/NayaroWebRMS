import { useSyncExternalStore } from 'react';
import { isAlertSoundReady, playNewTicketAlert, unlockAlertSound } from '@/lib/alertSound';
import { readStorage, removeStorage, writeStorage } from '@/lib/storage';
import type { AppNotification } from './notificationRules';

/**
 * The bell's list, the pop-ups and the sound switch.
 *
 * A module store rather than React state: notifications arrive from the socket
 * whatever screen is open, and the header bell, the kitchen board's own bell
 * and the pop-ups all read the same list.
 *
 * The list is kept per staff member on this device, so a shared till does not
 * show the morning cashier's alerts to the evening one, and it survives a
 * reload. It is a convenience, not a record: capped and trimmed to a day.
 */

const MAX_KEPT = 40;
const KEEP_MS = 24 * 60 * 60 * 1000;
const TOAST_MS = 7000;
const SOUND_KEY = 'nayaro.notifications.sound';

export interface NotificationState {
  readonly items: readonly AppNotification[];
  readonly unread: number;
  /** Shown as pop-ups for a few seconds; the newest last. */
  readonly toasts: readonly AppNotification[];
  /** The user's choice. Off until they switch it on. */
  readonly soundOn: boolean;
  /** Whether the browser will actually play it right now. */
  readonly soundReady: boolean;
  /** The bell's list is open; pop-ups would only repeat it on top. */
  readonly panelOpen: boolean;
}

let storageKey: string | null = null;
let state: NotificationState = {
  items: [],
  unread: 0,
  toasts: [],
  soundOn: readStorage(SOUND_KEY) === 'on',
  soundReady: isAlertSoundReady(),
  panelOpen: false,
};
const listeners = new Set<() => void>();
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

function set(patch: Partial<NotificationState>): void {
  const next = { ...state, ...patch };
  next.unread = next.items.filter((item) => !item.read).length;
  state = next;
  for (const listener of listeners) listener();
}

function persist(): void {
  if (storageKey !== null) writeStorage(storageKey, JSON.stringify(state.items));
}

function load(key: string): AppNotification[] {
  try {
    const parsed: unknown = JSON.parse(readStorage(key) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - KEEP_MS;
    return (parsed as AppNotification[])
      .filter((item) => typeof item.id === 'string' && typeof item.at === 'number' && item.at > cutoff)
      .slice(0, MAX_KEPT);
  } catch {
    return [];
  }
}

/** Points the store at whoever is signed in. Null on sign-out. */
export function bindNotificationsTo(staffId: string | null): void {
  const key = staffId === null ? null : `nayaro.notifications.${staffId}`;
  if (key === storageKey) return;
  storageKey = key;
  for (const timer of toastTimers.values()) clearTimeout(timer);
  toastTimers.clear();
  set({ items: key === null ? [] : load(key), toasts: [] });
}

export function pushNotification(item: AppNotification): void {
  // A reconnect can replay an event; the id makes that harmless.
  if (state.items.some((existing) => existing.id === item.id)) return;

  set({
    items: [item, ...state.items].slice(0, MAX_KEPT),
    toasts: state.panelOpen ? state.toasts : [...state.toasts.slice(-2), item],
  });
  persist();
  toastTimers.set(
    item.id,
    setTimeout(() => {
      dismissToast(item.id);
    }, TOAST_MS),
  );

  if (state.soundOn) playNewTicketAlert(item.chimes);
  refreshSoundReady();
}

export function setPanelOpen(open: boolean): void {
  if (open === state.panelOpen) return;
  set(open ? { panelOpen: true, toasts: [] } : { panelOpen: false });
}

export function dismissToast(id: string): void {
  const timer = toastTimers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  toastTimers.delete(id);
  if (state.toasts.some((toast) => toast.id === id)) {
    set({ toasts: state.toasts.filter((toast) => toast.id !== id) });
  }
}

export function markRead(id: string): void {
  if (!state.items.some((item) => item.id === id && !item.read)) return;
  set({ items: state.items.map((item) => (item.id === id ? { ...item, read: true } : item)) });
  persist();
}

export function markAllRead(): void {
  if (state.unread === 0) return;
  set({ items: state.items.map((item) => (item.read ? item : { ...item, read: true })) });
  persist();
}

export function clearNotifications(): void {
  set({ items: [] });
  if (storageKey !== null) removeStorage(storageKey);
}

function refreshSoundReady(): void {
  const ready = isAlertSoundReady();
  if (ready !== state.soundReady) set({ soundReady: ready });
}

/**
 * Switches the sound on or off. MUST be called from a tap or click: browsers
 * only allow audio after a gesture, and switching it on plays a short test so
 * the user knows the speaker works before service rather than during it.
 */
export function setSoundOn(on: boolean): void {
  writeStorage(SOUND_KEY, on ? 'on' : 'off');
  if (on) {
    unlockAlertSound();
    playNewTicketAlert(2);
  }
  set({ soundOn: on });
  // The audio context resumes asynchronously.
  setTimeout(refreshSoundReady, 300);
}

/*
 * After a reload the user's choice is remembered but the browser has locked
 * audio again until the next gesture. Any tap anywhere re-opens it, so a
 * kitchen tablet that rebooted overnight is loud again the moment a cook
 * touches it.
 */
if (typeof document !== 'undefined') {
  const reopen = (): void => {
    if (!state.soundOn || isAlertSoundReady()) return;
    unlockAlertSound();
    setTimeout(refreshSoundReady, 300);
  };
  document.addEventListener('pointerdown', reopen, { capture: true });
  document.addEventListener('keydown', reopen, { capture: true });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNotifications(): NotificationState {
  return useSyncExternalStore(subscribe, () => state);
}
