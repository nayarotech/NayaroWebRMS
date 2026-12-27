/**
 * Online ordering contracts: the owner's settings, the public ordering page,
 * and the incoming-orders queue staff accept or decline.
 *
 * Money is integer paisa, distances are kilometres in settings and metres on
 * a placed order, times are "HH:MM" in the restaurant's own timezone.
 */

export type OnlineFulfilment = 'PICKUP' | 'DELIVERY';
export type OnlineOrderStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED';

/** One opening window. day: 0 = Sunday ... 6 = Saturday. close may be "24:00". */
export interface OnlineHoursWindow {
  readonly day: number;
  readonly open: string;
  readonly close: string;
}

/** Delivery is priced by straight-line distance: the first tier that reaches the address applies. */
export interface DeliveryTier {
  readonly upToKm: number;
  readonly feePaisa: number;
  readonly minOrderPaisa: number;
}

export interface OnlineSettingsDto {
  readonly enabled: boolean;
  readonly paused: boolean;
  readonly pickupEnabled: boolean;
  readonly deliveryEnabled: boolean;
  readonly pickupPrepMinutes: number;
  readonly deliveryPrepMinutes: number;
  readonly minOrderPaisa: number;
  readonly storeLat: number | null;
  readonly storeLng: number | null;
  readonly storeAddress: string | null;
  readonly deliveryTiers: readonly DeliveryTier[];
  readonly hours: readonly OnlineHoursWindow[];
  readonly checkoutNote: string | null;
}

export interface OnlineSettingsResponse {
  readonly settings: OnlineSettingsDto;
  /** Workspace code, for building the public link. */
  readonly workspace: string;
  readonly timezone: string;
}

export type UpdateOnlineSettingsRequest = OnlineSettingsDto;

export interface OnlineMenuItemDto {
  readonly id: string;
  readonly name: string;
  readonly categoryId: string;
  readonly category: string;
  readonly pricePaisa: number;
  readonly onlineEnabled: boolean;
  readonly isAvailable: boolean;
}

export interface OnlineMenuItemsResponse {
  readonly items: readonly OnlineMenuItemDto[];
}

export interface UpdateOnlineMenuRequest {
  readonly itemIds: readonly string[];
  readonly onlineEnabled: boolean;
}

// --- public ordering page ------------------------------------------------------

export interface PublicOnlineItem {
  readonly id: string;
  readonly name: string;
  readonly nameNp: string | null;
  readonly pricePaisa: number;
  readonly isAvailable: boolean;
}

export interface PublicOnlineCategory {
  readonly id: string;
  readonly name: string;
  readonly items: readonly PublicOnlineItem[];
}

export interface PublicOnlineResponse {
  readonly restaurant: { readonly name: string; readonly address: string; readonly phone: string };
  /** True when orders are being accepted right now (enabled, not paused, inside hours). */
  readonly isOpen: boolean;
  /** Why ordering is closed, in words for the guest; null when open. */
  readonly closedReason: string | null;
  readonly pickupEnabled: boolean;
  /** Delivery is offered only when it is switched on AND a store location and tiers exist. */
  readonly deliveryEnabled: boolean;
  readonly pickupPrepMinutes: number;
  readonly deliveryPrepMinutes: number;
  readonly minOrderPaisa: number;
  readonly store: { readonly lat: number; readonly lng: number } | null;
  readonly deliveryTiers: readonly DeliveryTier[];
  readonly hours: readonly OnlineHoursWindow[];
  readonly timezone: string;
  readonly checkoutNote: string | null;
  readonly categories: readonly PublicOnlineCategory[];
}

export interface PlaceOnlineOrderRequest {
  readonly workspace: string;
  readonly fulfilment: OnlineFulfilment;
  readonly customerName: string;
  readonly customerPhone: string;
  readonly deliveryAddress?: string;
  readonly deliveryLat?: number;
  readonly deliveryLng?: number;
  readonly note?: string;
  readonly lines: readonly { readonly menuItemId: string; readonly quantity: number }[];
}

export interface PublicOnlineOrderStatus {
  readonly number: number;
  readonly status: OnlineOrderStatus;
  readonly fulfilment: OnlineFulfilment;
  readonly totalPaisa: number;
  readonly declineReason: string | null;
  readonly createdAt: string;
  readonly restaurantName: string;
  readonly restaurantPhone: string;
}

export interface PlaceOnlineOrderResponse {
  readonly trackingToken: string;
  readonly order: PublicOnlineOrderStatus;
}

// --- staff queue ------------------------------------------------------------------

export interface OnlineOrderLineDto {
  readonly menuItemId: string;
  readonly name: string;
  readonly quantity: number;
  readonly unitPricePaisa: number;
}

export interface OnlineOrderDto {
  readonly id: string;
  readonly number: number;
  readonly fulfilment: OnlineFulfilment;
  readonly status: OnlineOrderStatus;
  readonly customerName: string;
  readonly customerPhone: string;
  readonly deliveryAddress: string | null;
  readonly deliveryLat: number | null;
  readonly deliveryLng: number | null;
  readonly distanceMeters: number | null;
  readonly note: string | null;
  readonly lines: readonly OnlineOrderLineDto[];
  readonly subtotalPaisa: number;
  readonly deliveryFeePaisa: number;
  readonly totalPaisa: number;
  /** The takeaway order created on acceptance. */
  readonly order: { readonly id: string; readonly orderNumber: number; readonly status: string } | null;
  readonly declineReason: string | null;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly createdAt: string;
}

export interface OnlineOrdersResponse {
  readonly orders: readonly OnlineOrderDto[];
}

export interface OnlineOrderResponse {
  readonly order: OnlineOrderDto;
}

export interface DeclineOnlineOrderRequest {
  readonly reason: string;
}

export const ONLINE_ORDER_EVENT = 'online:order' as const;

export interface OnlineOrderEventPayload {
  readonly restaurantId: string;
  readonly onlineOrderId: string;
  readonly kind: 'placed' | 'decided';
  /**
   * Set when kind is 'placed', to word the staff notification. The guest's
   * first name and the total only - no phone number or address on the wire.
   */
  readonly summary?: {
    readonly number: number;
    readonly fulfilment: OnlineFulfilment;
    readonly customerName: string;
    readonly totalPaisa: number;
  };
}
