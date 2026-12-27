import {
  hasServicePermission,
  type AuthenticatedStaff,
  type KotCreatedPayload,
  type KotUpdatedPayload,
  type OnlineOrderEventPayload,
  type OrderType,
} from '@nayaro/shared';
import { formatPaisa } from '@/lib/money';

/**
 * Who hears what. Pure, so the rules can be read in one place and tested.
 *
 * Each alert goes to whoever can ACT on it, which is what keeps people from
 * switching the sound off after a week:
 *
 *  - a new ticket       -> the kitchen (and the owner / manager, who see everything)
 *  - food is ready      -> whoever serves: waiters, cashiers, owner, manager
 *  - a ticket is voided -> the kitchen, so nobody keeps cooking it
 *  - an online order    -> whoever accepts it: owner, manager, cashier
 *
 * Nobody is told about their own action: the waiter who pressed "Send to
 * kitchen" already knows.
 */

export type NotificationKind = 'KITCHEN_NEW' | 'KITCHEN_VOID' | 'FOOD_READY' | 'ONLINE_ORDER';

export interface AppNotification {
  /** Stable per event, so a replayed socket event cannot notify twice. */
  readonly id: string;
  readonly kind: NotificationKind;
  readonly title: string;
  readonly body: string;
  /** Where tapping the notification goes. */
  readonly href: string;
  /** Epoch ms. */
  readonly at: number;
  readonly read: boolean;
  /** How many chimes. The kitchen's own alarm is the longest. */
  readonly chimes: number;
}

type Staff = Pick<AuthenticatedStaff, 'id' | 'role' | 'canTakeOrders' | 'canManageKitchen'>;

const isManagement = (staff: Staff): boolean => staff.role === 'OWNER' || staff.role === 'MANAGER';
const hearsKitchen = (staff: Staff): boolean => hasServicePermission(staff, 'MANAGE_KITCHEN');
const hearsReady = (staff: Staff): boolean => hasServicePermission(staff, 'TAKE_ORDERS');
const hearsOnline = (staff: Staff): boolean => isManagement(staff) || staff.role === 'CASHIER';

function place(tableName: string | null, orderType: OrderType, orderNumber: number): string {
  if (tableName !== null) return tableName;
  return orderType === 'TAKEAWAY' ? `Takeaway #${String(orderNumber)}` : `Order #${String(orderNumber)}`;
}

function units(count: number): string {
  return `${String(count)} ${count === 1 ? 'item' : 'items'}`;
}

export function fromKotCreated(event: KotCreatedPayload, staff: Staff, now: number): AppNotification | null {
  if (!hearsKitchen(staff) || event.actor?.staffId === staff.id) return null;
  const where = place(event.tableName, event.orderType, event.orderNumber);
  const from =
    event.source === 'ONLINE' ? 'online order' : event.actor === null ? null : `from ${event.actor.name}`;
  return {
    id: `kot-new:${event.kotId}`,
    kind: 'KITCHEN_NEW',
    title: `New ticket · ${where}`,
    body: [`KOT #${String(event.kotNumber)}`, units(event.itemCount), from].filter(Boolean).join(' · '),
    href: '/kitchen',
    at: now,
    read: false,
    // The kitchen's alarm carries over a wok burner; the owner's is a nudge.
    chimes: staff.role === 'KITCHEN' || !isManagement(staff) ? 4 : 2,
  };
}

export function fromKotUpdated(event: KotUpdatedPayload, staff: Staff, now: number): AppNotification | null {
  if (event.actor?.staffId === staff.id) return null;
  const where = place(event.tableName, event.orderType, event.orderNumber);

  if (event.status === 'READY' && hearsReady(staff)) {
    return {
      id: `kot-ready:${event.kotId}`,
      kind: 'FOOD_READY',
      title: `Food ready · ${where}`,
      body: `KOT #${String(event.kotNumber)} is ready to serve`,
      href: `/orders/${event.orderId}`,
      at: now,
      read: false,
      chimes: 3,
    };
  }

  if (event.status === 'VOID' && hearsKitchen(staff)) {
    return {
      id: `kot-void:${event.kotId}`,
      kind: 'KITCHEN_VOID',
      title: `Ticket cancelled · ${where}`,
      body: `KOT #${String(event.kotNumber)} was voided - stop cooking it`,
      href: '/kitchen',
      at: now,
      read: false,
      chimes: 2,
    };
  }

  return null;
}

export function fromOnlineOrder(event: OnlineOrderEventPayload, staff: Staff, now: number): AppNotification | null {
  if (event.kind !== 'placed' || !hearsOnline(staff)) return null;
  const summary = event.summary;
  return {
    id: `online:${event.onlineOrderId}`,
    kind: 'ONLINE_ORDER',
    title: summary === undefined ? 'New online order' : `New online order #${String(summary.number)}`,
    body:
      summary === undefined
        ? 'Accept or decline it in Online orders'
        : `${summary.customerName} · ${summary.fulfilment === 'DELIVERY' ? 'Delivery' : 'Pickup'} · ${formatPaisa(summary.totalPaisa)}`,
    href: '/online',
    at: now,
    read: false,
    chimes: 4,
  };
}
