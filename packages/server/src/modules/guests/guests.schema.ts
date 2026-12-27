import { z } from 'zod';
import {
  GUEST_GENDERS,
  GUEST_MESSAGE_KINDS,
  GUEST_OFFER_KINDS,
  GUEST_SEGMENTS,
  GUEST_TEMPLATE_MAX_LENGTH,
} from '@nayaro/shared';

const workspace = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'Unknown restaurant.');
/** A table QR token (uuid). */
const tableToken = z.string().trim().min(8).max(64);
const name = z.string().trim().min(2, 'Enter your name.').max(60, 'That name is too long.');
const phone = z.string().trim().min(7, 'Enter your mobile number.').max(20, 'Enter your mobile number.');

export const guestInfoQuerySchema = z.object({
  workspace,
  table: tableToken.optional(),
});

export const guestSignupSchema = z.object({
  workspace,
  table: tableToken.optional(),
  name,
  phone,
  birthday: z
    .object({
      calendar: z.enum(['AD', 'BS']),
      year: z.int().min(1900).max(2100),
      month: z.int().min(1).max(12),
      day: z.int().min(1).max(32),
    })
    .nullable()
    .optional(),
  celebrates: z.enum(['AD', 'BS']),
  gender: z.enum(GUEST_GENDERS),
  marketingOptIn: z.boolean(),
});

/** A device token is 43 base64url characters; anything else is refused before hashing. */
const deviceToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Unknown device.');

export const guestMeQuerySchema = z.object({ workspace, token: deviceToken });

export const guestCheckInSchema = z.object({ workspace, token: deviceToken, table: tableToken });

export const guestListQuerySchema = z.object({
  segment: z.enum(GUEST_SEGMENTS).default('today'),
  q: z.string().trim().max(60).optional(),
});

export const guestLookupQuerySchema = z.object({
  q: z.string().trim().min(2, 'Type at least two characters.').max(40),
});

export const createGuestSchema = z.object({ name, phone });

export const setOrderGuestSchema = z.object({ customerId: z.string().min(1).nullable() });

export const guestMessageSchema = z.object({
  kind: z.enum(GUEST_MESSAGE_KINDS),
  // The rendered text, footer included: a template plus name, address and map link.
  body: z.string().trim().min(1, 'The message is empty.').max(GUEST_TEMPLATE_MAX_LENGTH + 600),
});

/** A guest offer: 0 (off) to 100%, in basis points. */
const offerBp = z.int().min(0).max(10000, 'An offer cannot be more than 100%.');

export const updateGuestSettingsSchema = z.object({
  expectedVersion: z.int().min(0),
  signupEnabled: z.boolean().optional(),
  bannerTitle: z.string().trim().min(1, 'Add a headline.').max(80).optional(),
  bannerBody: z.string().trim().max(200).optional(),
  offers: z
    .object({
      welcomeOfferBp: offerBp.optional(),
      birthdayOfferBp: offerBp.optional(),
      regularOfferBp: offerBp.optional(),
      regularVisits: z.int().min(2, 'A regular needs at least 2 visits.').max(50).optional(),
      regularWindowDays: z.int().min(7, 'Count visits over at least 7 days.').max(365).optional(),
    })
    .optional(),
  templates: z
    .partialRecord(
      z.enum(GUEST_MESSAGE_KINDS),
      z.string().trim().min(1, 'A message cannot be empty.').max(GUEST_TEMPLATE_MAX_LENGTH).nullable(),
    )
    .optional(),
});

export const applyGuestOfferSchema = z.object({ kind: z.enum(GUEST_OFFER_KINDS) });

export const createCampaignSchema = z.object({
  kind: z.enum(GUEST_MESSAGE_KINDS).refine((kind) => kind !== 'THANKS', 'A thank-you is for one guest, not a campaign.'),
  template: z.string().trim().min(1, 'The message is empty.').max(GUEST_TEMPLATE_MAX_LENGTH),
});

export const campaignSendSchema = z.object({
  customerId: z.string().min(1),
  body: z.string().trim().min(1, 'The message is empty.').max(GUEST_TEMPLATE_MAX_LENGTH + 600),
});
