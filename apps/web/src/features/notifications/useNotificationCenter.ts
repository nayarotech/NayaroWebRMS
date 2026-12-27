import { useEffect } from 'react';
import {
  ONLINE_ORDER_EVENT,
  REALTIME_EVENTS,
  type KotCreatedPayload,
  type KotUpdatedPayload,
  type OnlineOrderEventPayload,
} from '@nayaro/shared';
import { subscribeToRealtimeEvent } from '@/services/socket';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { fromKotCreated, fromKotUpdated, fromOnlineOrder, type AppNotification } from './notificationRules';
import { bindNotificationsTo, pushNotification, useNotifications } from './notificationStore';

/**
 * Turns realtime events into notifications for whoever is signed in. Mounted
 * once, in the app shell, so alerts arrive on every screen - not only on the
 * kitchen board or the online-orders page.
 */
export function useNotificationCenter(): void {
  const { staff } = useAuth();
  const { unread } = useNotifications();

  useEffect(() => {
    bindNotificationsTo(staff?.id ?? null);
  }, [staff?.id]);

  // Signing out leaves the shell: let go of the list and the tab count.
  useEffect(
    () => () => {
      bindNotificationsTo(null);
      document.title = document.title.replace(/^\(\d+\+?\)\s*/, '');
    },
    [],
  );

  useEffect(() => {
    if (staff === null) return;
    const push = (item: AppNotification | null): void => {
      if (item !== null) pushNotification(item);
    };
    const unsubscribers = [
      subscribeToRealtimeEvent<KotCreatedPayload>(REALTIME_EVENTS.kotCreated, (event) => {
        push(fromKotCreated(event, staff, Date.now()));
      }),
      subscribeToRealtimeEvent<KotUpdatedPayload>(REALTIME_EVENTS.kotUpdated, (event) => {
        push(fromKotUpdated(event, staff, Date.now()));
      }),
      subscribeToRealtimeEvent<OnlineOrderEventPayload>(ONLINE_ORDER_EVENT, (event) => {
        push(fromOnlineOrder(event, staff, Date.now()));
      }),
    ];
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, [staff]);

  // "(3) Nayaro RMS" in the tab, for a till with the browser behind something else.
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\)\s*/, '');
    document.title = unread > 0 ? `(${unread > 9 ? '9+' : String(unread)}) ${base}` : base;
  }, [unread]);
}
