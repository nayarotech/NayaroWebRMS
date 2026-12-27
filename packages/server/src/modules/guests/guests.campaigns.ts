import type { NayaroPrismaClient } from '@nayaro/database';
import {
  normalizeNepaliMobile,
  type GuestCampaignDetail,
  type GuestCampaignListResponse,
  type GuestCampaignRecipient,
  type GuestCampaignSummary,
  type GuestMessageDto,
  type GuestMessageKind,
} from '@nayaro/shared';
import { ApiError } from '../../utils/apiError';
import { campaignSendSchema, createCampaignSchema } from './guests.schema';

/**
 * Campaigns: Dashain, Tihar, new year - one message for every guest who agreed
 * to offers.
 *
 * WhatsApp click-to-chat opens one chat at a time, so a campaign is a list to
 * work through: staff open each guest's chat with the message typed in and
 * press send. Each opened chat is recorded, so the list shows who is left and
 * a second person can pick up where the first stopped. When the WhatsApp
 * Business API arrives, the same campaign can be sent in one go.
 */

type Db = NayaroPrismaClient;

/** Guests a campaign may message: agreed to offers, active, with a Nepali mobile. */
async function reachableGuests(prisma: Db, restaurantId: string) {
  const customers = await prisma.customer.findMany({
    where: { restaurantId, isActive: true, marketingOptIn: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, phone: true, phoneKey: true },
  });
  return customers
    .map((row) => ({ id: row.id, name: row.name, whatsappPhone: row.phoneKey ?? (row.phone ? normalizeNepaliMobile(row.phone) : null) }))
    .filter((row): row is { id: string; name: string; whatsappPhone: string } => row.whatsappPhone !== null);
}

function summary(row: {
  id: string;
  kind: string;
  template: string;
  createdAt: Date;
  staff: { name: string };
  messages: readonly { customerId: string }[];
}): GuestCampaignSummary {
  return {
    id: row.id,
    kind: row.kind as GuestMessageKind,
    template: row.template,
    createdAt: row.createdAt.toISOString(),
    staffName: row.staff.name,
    sent: new Set(row.messages.map((message) => message.customerId)).size,
  };
}

const SUMMARY_INCLUDE = {
  staff: { select: { name: true } },
  messages: { select: { customerId: true } },
} as const;

export async function listCampaigns(prisma: Db, restaurantId: string): Promise<GuestCampaignListResponse> {
  const [reachable, campaigns] = await Promise.all([
    reachableGuests(prisma, restaurantId),
    prisma.guestCampaign.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: SUMMARY_INCLUDE,
    }),
  ]);
  return { reachable: reachable.length, campaigns: campaigns.map(summary) };
}

export async function getCampaign(prisma: Db, restaurantId: string, campaignId: string): Promise<GuestCampaignDetail> {
  const campaign = await prisma.guestCampaign.findFirst({
    where: { id: campaignId, restaurantId },
    include: { staff: { select: { name: true } }, messages: { select: { customerId: true, createdAt: true } } },
  });
  if (campaign === null) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'That campaign does not exist.');
  const sentAt = new Map<string, Date>();
  for (const message of campaign.messages) {
    const earlier = sentAt.get(message.customerId);
    if (earlier === undefined || message.createdAt < earlier) sentAt.set(message.customerId, message.createdAt);
  }
  const recipients: GuestCampaignRecipient[] = (await reachableGuests(prisma, restaurantId)).map((guest) => ({
    customerId: guest.id,
    name: guest.name,
    whatsappPhone: guest.whatsappPhone,
    sentAt: sentAt.get(guest.id)?.toISOString() ?? null,
  }));
  // Still to message first, in name order; done ones after.
  recipients.sort((a, b) => Number(a.sentAt !== null) - Number(b.sentAt !== null) || a.name.localeCompare(b.name));
  return { campaign: summary(campaign), recipients };
}

export async function createCampaign(
  prisma: Db,
  restaurantId: string,
  staffId: string,
  rawInput: unknown,
): Promise<GuestCampaignDetail> {
  const input = createCampaignSchema.parse(rawInput);
  const created = await prisma.guestCampaign.create({
    data: { restaurantId, staffId, kind: input.kind, template: input.template },
    select: { id: true },
  });
  return getCampaign(prisma, restaurantId, created.id);
}

/** Records that a guest's chat was opened for this campaign. */
export async function recordCampaignMessage(
  prisma: Db,
  restaurantId: string,
  staffId: string,
  campaignId: string,
  rawInput: unknown,
): Promise<GuestMessageDto> {
  const input = campaignSendSchema.parse(rawInput);
  const [campaign, customer] = await Promise.all([
    prisma.guestCampaign.findFirst({ where: { id: campaignId, restaurantId }, select: { id: true, kind: true } }),
    prisma.customer.findFirst({
      where: { id: input.customerId, restaurantId, isActive: true },
      select: { marketingOptIn: true, phone: true, phoneKey: true },
    }),
  ]);
  if (campaign === null) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'That campaign does not exist.');
  if (customer === null) throw new ApiError(404, 'GUEST_NOT_FOUND', 'That guest does not exist.');
  if (!customer.marketingOptIn) {
    throw new ApiError(409, 'GUEST_NOT_OPTED_IN', 'This guest has not agreed to receive offers.');
  }
  if ((customer.phoneKey ?? (customer.phone ? normalizeNepaliMobile(customer.phone) : null)) === null) {
    throw new ApiError(409, 'GUEST_NO_MOBILE', 'This guest has no Nepali mobile number for WhatsApp.');
  }
  const row = await prisma.guestMessage.create({
    data: { restaurantId, customerId: input.customerId, staffId, kind: campaign.kind, body: input.body, campaignId: campaign.id },
    include: { staff: { select: { name: true } } },
  });
  return { id: row.id, kind: row.kind as GuestMessageKind, body: row.body, at: row.createdAt.toISOString(), staffName: row.staff.name };
}
