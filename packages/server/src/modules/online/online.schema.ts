import { z } from 'zod';

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Use a time like 09:30, or 24:00 for midnight.');

export const hoursWindowSchema = z.object({
  day: z.int().min(0).max(6),
  open: time,
  close: time,
});

export const deliveryTierSchema = z.object({
  upToKm: z.number().gt(0).max(100),
  feePaisa: z.int().min(0).max(10_000_000),
  minOrderPaisa: z.int().min(0).max(100_000_000),
});

export const onlineSettingsSchema = z
  .object({
    enabled: z.boolean(),
    paused: z.boolean(),
    pickupEnabled: z.boolean(),
    deliveryEnabled: z.boolean(),
    pickupPrepMinutes: z.int().min(0).max(600),
    deliveryPrepMinutes: z.int().min(0).max(600),
    minOrderPaisa: z.int().min(0).max(100_000_000),
    storeLat: z.number().min(-90).max(90).nullable(),
    storeLng: z.number().min(-180).max(180).nullable(),
    storeAddress: z.string().trim().max(300).nullable(),
    deliveryTiers: z.array(deliveryTierSchema).max(10),
    hours: z.array(hoursWindowSchema).max(28),
    checkoutNote: z.string().trim().max(500).nullable(),
  })
  .superRefine((value, ctx) => {
    const distances = value.deliveryTiers.map((tier) => tier.upToKm);
    if (new Set(distances).size !== distances.length) {
      ctx.addIssue({ code: 'custom', path: ['deliveryTiers'], message: 'Each delivery distance must be different.' });
    }
    if (value.deliveryEnabled && (value.storeLat === null || value.storeLng === null)) {
      ctx.addIssue({ code: 'custom', path: ['storeLat'], message: 'Set the store location on the map before turning on delivery.' });
    }
    if (value.deliveryEnabled && value.deliveryTiers.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['deliveryTiers'], message: 'Add at least one delivery distance before turning on delivery.' });
    }
  });

export const updateOnlineMenuSchema = z.object({
  itemIds: z.array(z.string().min(1).max(64)).min(1).max(2000),
  onlineEnabled: z.boolean(),
});

export const placeOnlineOrderSchema = z
  .object({
    workspace: z.string().trim().toLowerCase().min(3).max(40),
    fulfilment: z.enum(['PICKUP', 'DELIVERY']),
    customerName: z.string().trim().min(2, 'Enter your name.').max(80),
    customerPhone: z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9 -]{5,18}[0-9]$/, 'Enter a phone number we can call.'),
    deliveryAddress: z.string().trim().min(3).max(300).optional(),
    deliveryLat: z.number().min(-90).max(90).optional(),
    deliveryLng: z.number().min(-180).max(180).optional(),
    note: z.string().trim().max(300).optional(),
    lines: z
      .array(z.object({ menuItemId: z.string().min(1).max(64), quantity: z.int().min(1).max(50) }))
      .min(1, 'Your basket is empty.')
      .max(50),
  })
  .superRefine((value, ctx) => {
    if (
      value.fulfilment === 'DELIVERY' &&
      (value.deliveryAddress === undefined || value.deliveryLat === undefined || value.deliveryLng === undefined)
    ) {
      ctx.addIssue({ code: 'custom', path: ['deliveryAddress'], message: 'Choose your delivery address on the map.' });
    }
  });

export const declineOnlineOrderSchema = z.object({
  reason: z.string().trim().min(2, 'Give the guest a short reason.').max(200),
});

export const trackingTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,40}$/);
