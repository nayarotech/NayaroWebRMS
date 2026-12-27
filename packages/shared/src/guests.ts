/**
 * Guest CRM (Pro): table QR sign-up, check-ins, visits and WhatsApp messages.
 *
 * A guest is a Customer identified by their mobile number. A visit is a day on
 * which a paid order was linked to them - at billing, by the cashier, or from
 * a table check-in the cashier accepted.
 */

export type BirthdayCalendar = 'AD' | 'BS';
export type GuestGender = 'FEMALE' | 'MALE' | 'OTHER' | 'UNSAID';
export const GUEST_GENDERS: readonly GuestGender[] = ['FEMALE', 'MALE', 'OTHER', 'UNSAID'];

export type GuestSegment = 'today' | 'missing' | 'birthdays' | 'regulars' | 'all';
export const GUEST_SEGMENTS: readonly GuestSegment[] = ['today', 'missing', 'birthdays', 'regulars', 'all'];

export type GuestMessageKind = 'THANKS' | 'MISS_YOU' | 'BIRTHDAY' | 'NEW_YEAR' | 'DASHAIN' | 'TIHAR' | 'CUSTOM';
export const GUEST_MESSAGE_KINDS: readonly GuestMessageKind[] = [
  'THANKS',
  'MISS_YOU',
  'BIRTHDAY',
  'NEW_YEAR',
  'DASHAIN',
  'TIHAR',
  'CUSTOM',
];

export const GUEST_MESSAGE_LABELS: Readonly<Record<GuestMessageKind, string>> = {
  THANKS: 'Thanks for coming',
  MISS_YOU: 'We miss you',
  BIRTHDAY: 'Birthday',
  NEW_YEAR: 'New year',
  DASHAIN: 'Dashain',
  TIHAR: 'Tihar',
  CUSTOM: 'Custom message',
};

/** Kinds that promote the restaurant: only for guests who agreed to offers. */
export const PROMOTIONAL_KINDS: ReadonlySet<GuestMessageKind> = new Set([
  'MISS_YOU',
  'BIRTHDAY',
  'NEW_YEAR',
  'DASHAIN',
  'TIHAR',
  'CUSTOM',
]);

/**
 * Built-in messages. Short and a little cheeky, in the Nepali-English people
 * actually text in. No discount figures: an owner who wants "15% off" adds it
 * in Settings, so no restaurant ever promises an offer it did not choose.
 * {name} is the guest's first name, {restaurant} the restaurant's.
 */
export const DEFAULT_GUEST_TEMPLATES: Readonly<Record<GuestMessageKind, string>> = {
  THANKS:
    'Thank you for coming, {name}! 🙏 Hope the food made your day. Come back soon, we’ll keep your seat warm 😉',
  MISS_YOU:
    '{name}, timi bina hamro momo udas cha 🥟💔 It’s been a while! Come say hi this week, something special is waiting.',
  BIRTHDAY:
    'Happy birthday {name}! 🎂🎉 Cake ta timi nai ho 😉 Come celebrate with us this week, your birthday treat is on us.',
  NEW_YEAR:
    'Naya barsha ko subhakamana, {name}! 🎉 New year, new plate 🍽️ Start it with us at {restaurant}.',
  DASHAIN:
    'Dashain ko hardik subhakamana, {name}! 🪁 Tika pachi ko khana chai hamro ma? Come celebrate with us.',
  TIHAR: 'Shubha Deepawali, {name}! 🪔✨ Lights, sel roti and good food. Celebrate Tihar with us.',
  CUSTOM: 'Hi {name}! ',
};

export const GUEST_TEMPLATE_MAX_LENGTH = 600;

export interface GuestFooter {
  readonly restaurantName: string;
  readonly address: string;
  /** Google Maps link: the pin set for online ordering, else a search for the address. */
  readonly mapUrl: string;
}

/** The guest's first name, for a friendly greeting. */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName.trim();
}

/** Fills a template and adds the restaurant's name, address and map link. */
export function renderGuestMessage(template: string, guestName: string, footer: GuestFooter): string {
  const body = template
    .replaceAll('{name}', firstName(guestName))
    .replaceAll('{restaurant}', footer.restaurantName)
    .trim();
  const lines = [`— ${footer.restaurantName}`];
  if (footer.address.trim().length > 0) lines.push(`📍 ${footer.address.trim()}`);
  lines.push(footer.mapUrl);
  return `${body}\n\n${lines.join('\n')}`;
}

export function mapUrlFor(restaurantName: string, address: string, pin: { lat: number; lng: number } | null): string {
  if (pin !== null) return `https://maps.google.com/?q=${String(pin.lat)},${String(pin.lng)}`;
  return `https://maps.google.com/?q=${encodeURIComponent(`${restaurantName}, ${address}`)}`;
}

/**
 * A Nepali mobile number as its 10 digits (98XXXXXXXX / 97XXXXXXXX), or null.
 * Accepts spaces, dashes and a +977 / 977 prefix.
 */
export function normalizeNepaliMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (/^9[78]\d{8}$/.test(digits)) return digits;
  if (/^9779[78]\d{8}$/.test(digits)) return digits.slice(3);
  return null;
}

/** Click-to-chat link: opens WhatsApp or WhatsApp Business with the text typed in. */
export function whatsappLink(phoneKey: string, text: string): string {
  return `https://wa.me/977${phoneKey}?text=${encodeURIComponent(text)}`;
}

// ---------------------------------------------------------------------------
// Public (guest's phone)
// ---------------------------------------------------------------------------

/** GET /public/guest?workspace=&table= */
export interface PublicGuestInfoResponse {
  readonly restaurantName: string;
  readonly bannerTitle: string;
  readonly bannerBody: string;
  /** The table in the scanned QR code, when it is valid. */
  readonly table: { readonly name: string } | null;
}

export interface GuestBirthdayInput {
  readonly calendar: BirthdayCalendar;
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** POST /public/guest/signup */
export interface GuestSignupRequest {
  readonly workspace: string;
  /** The table's QR token, when the guest scanned a table code. */
  readonly table?: string;
  readonly name: string;
  readonly phone: string;
  readonly birthday?: GuestBirthdayInput | null;
  readonly celebrates: BirthdayCalendar;
  readonly gender: GuestGender;
  readonly marketingOptIn: boolean;
}

export interface GuestSignupResponse {
  /** Kept in this browser so the next scan says "welcome back". */
  readonly deviceToken: string;
  readonly firstName: string;
  readonly checkedIn: boolean;
  readonly tableName: string | null;
}

/** GET /public/guest/me?workspace=&token= */
export interface PublicGuestMeResponse {
  readonly firstName: string;
}

/** POST /public/guest/checkin */
export interface GuestCheckInRequest {
  readonly workspace: string;
  readonly token: string;
  readonly table: string;
}

export interface GuestCheckInResponse {
  readonly firstName: string;
  readonly tableName: string;
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

export interface GuestBirthdayDto {
  /** Next occurrence, Gregorian "YYYY-MM-DD". */
  readonly nextDate: string;
  /** 0 = today. */
  readonly inDays: number;
  readonly calendar: BirthdayCalendar;
  /** e.g. "12 Poush (BS)" or "27 Dec". */
  readonly label: string;
}

export interface GuestRowDto {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  /** 10-digit mobile for WhatsApp; null when the phone is not a Nepali mobile. */
  readonly whatsappPhone: string | null;
  readonly gender: GuestGender | null;
  readonly marketingOptIn: boolean;
  readonly source: 'QR' | 'STAFF';
  readonly visits: number;
  readonly visitsLast30Days: number;
  readonly lastVisitDate: string | null;
  readonly daysSinceLastVisit: number | null;
  /** Median days between visits; null with fewer than two visits. */
  readonly usualGapDays: number | null;
  readonly spentPaisa: number;
  readonly birthday: GuestBirthdayDto | null;
  readonly lastMessage: { readonly kind: GuestMessageKind; readonly at: string } | null;
  readonly joinedAt: string;
}

/** GET /guests?segment=&q= */
export interface GuestListResponse {
  readonly segment: GuestSegment;
  readonly today: string;
  readonly counts: Readonly<Record<GuestSegment, number>>;
  readonly rows: readonly GuestRowDto[];
}

export interface GuestMessageDto {
  readonly id: string;
  readonly kind: GuestMessageKind;
  readonly body: string;
  readonly at: string;
  readonly staffName: string;
}

/** GET /guests/:id */
export interface GuestDetailResponse {
  readonly guest: GuestRowDto & {
    readonly dateOfBirth: string | null;
    readonly birthdayCalendar: BirthdayCalendar | null;
  };
  readonly visits: readonly { readonly businessDate: string; readonly spentPaisa: number }[];
  readonly messages: readonly GuestMessageDto[];
}

/** POST /guests/:id/messages - recorded when staff open WhatsApp with it. */
export interface GuestMessageRequest {
  readonly kind: GuestMessageKind;
  readonly body: string;
}

export interface GuestSettingsDto {
  readonly signupEnabled: boolean;
  readonly bannerTitle: string;
  readonly bannerBody: string;
  /** Effective templates: the owner's edit, else the built-in one. */
  readonly templates: Readonly<Record<GuestMessageKind, string>>;
  readonly customised: readonly GuestMessageKind[];
  readonly footer: GuestFooter;
  readonly workspace: string;
  readonly offers: GuestOfferSettings;
  readonly version: number;
}

/** Guest offers given at billing. Rates are basis points; 0 switches an offer off. */
export interface GuestOfferSettings {
  /** Once, on a visit after the guest joined from the table QR code. */
  readonly welcomeOfferBp: number;
  /** Once a year, within a week either side of the birthday. */
  readonly birthdayOfferBp: number;
  /** On every bill while the guest is a regular. */
  readonly regularOfferBp: number;
  /** A regular has at least this many visits... */
  readonly regularVisits: number;
  /** ...within this many days. */
  readonly regularWindowDays: number;
}

/** PATCH /guests/settings. A template set to null goes back to the built-in one. */
export interface UpdateGuestSettingsRequest {
  readonly expectedVersion: number;
  readonly signupEnabled?: boolean;
  readonly bannerTitle?: string;
  readonly bannerBody?: string;
  readonly templates?: Partial<Record<GuestMessageKind, string | null>>;
  readonly offers?: Partial<GuestOfferSettings>;
}

/** GET /guests/tables: one QR code per table. */
export interface GuestTableQrDto {
  readonly id: string;
  readonly name: string;
  readonly areaName: string;
  readonly qrToken: string;
}
export interface GuestTablesResponse {
  readonly workspace: string;
  readonly tables: readonly GuestTableQrDto[];
}

export interface OrderGuestSuggestion {
  readonly checkInId: string;
  readonly customerId: string;
  readonly name: string;
  /** Last three digits only: the cashier confirms with the guest. */
  readonly phoneHint: string | null;
  readonly minutesAgo: number;
}

/** GET /orders/:id/guest */
export interface OrderGuestResponse {
  readonly orderId: string;
  readonly guest: {
    readonly id: string;
    readonly name: string;
    readonly phone: string | null;
    readonly visits: number;
    readonly lastVisitDate: string | null;
  } | null;
  /** Recent check-ins at this order's table not yet linked to an order. */
  readonly suggestions: readonly OrderGuestSuggestion[];
  /** The offers the restaurant gives, and whether this guest can have each now. */
  readonly offers: readonly OrderGuestOffer[];
  /** The guest offer on this order, if one was applied. */
  readonly appliedOffer: { readonly kind: GuestOfferKind; readonly discountBp: number } | null;
}

export type GuestOfferKind = 'WELCOME' | 'BIRTHDAY' | 'REGULAR';
export const GUEST_OFFER_KINDS: readonly GuestOfferKind[] = ['WELCOME', 'BIRTHDAY', 'REGULAR'];
export const GUEST_OFFER_LABELS: Readonly<Record<GuestOfferKind, string>> = {
  WELCOME: 'Welcome offer',
  BIRTHDAY: 'Birthday treat',
  REGULAR: 'Regular guest',
};

export interface OrderGuestOffer {
  readonly kind: GuestOfferKind;
  readonly discountBp: number;
  readonly available: boolean;
  /** Why not, when it is not available; what it is for, when it is. */
  readonly note: string;
}

/** POST /orders/:id/guest/offer */
export interface ApplyGuestOfferRequest {
  readonly kind: GuestOfferKind;
}

/** POST /orders/:id/guest */
export interface SetOrderGuestRequest {
  readonly customerId: string | null;
}

/** GET /guests/lookup?q= - for the cashier: by phone digits or name. */
export interface GuestLookupResponse {
  readonly matches: readonly {
    readonly id: string;
    readonly name: string;
    readonly phone: string | null;
    readonly visits: number;
  }[];
}

/** POST /guests - the cashier adds a guest who did not scan. */
export interface CreateGuestRequest {
  readonly name: string;
  readonly phone: string;
}

/** Bikram Sambat months, 1 = Baishakh. */
export const BS_MONTH_NAMES: readonly string[] = [
  'Baishakh',
  'Jestha',
  'Ashadh',
  'Shrawan',
  'Bhadra',
  'Ashwin',
  'Kartik',
  'Mangsir',
  'Poush',
  'Magh',
  'Falgun',
  'Chaitra',
];

// ---------------------------------------------------------------------------
// Campaigns: one message to every guest who agreed to offers
// ---------------------------------------------------------------------------

export interface GuestCampaignSummary {
  readonly id: string;
  readonly kind: GuestMessageKind;
  readonly template: string;
  readonly createdAt: string;
  readonly staffName: string;
  /** Guests whose chat was opened for this campaign. */
  readonly sent: number;
}

/** GET /guests/campaigns */
export interface GuestCampaignListResponse {
  /** Guests who agreed to offers and have a Nepali mobile: who a campaign reaches. */
  readonly reachable: number;
  readonly campaigns: readonly GuestCampaignSummary[];
}

export interface GuestCampaignRecipient {
  readonly customerId: string;
  readonly name: string;
  readonly whatsappPhone: string;
  /** When their chat was opened for this campaign; null if not yet. */
  readonly sentAt: string | null;
}

/** GET /guests/campaigns/:id */
export interface GuestCampaignDetail {
  readonly campaign: GuestCampaignSummary;
  readonly recipients: readonly GuestCampaignRecipient[];
}

/** POST /guests/campaigns */
export interface CreateGuestCampaignRequest {
  readonly kind: GuestMessageKind;
  readonly template: string;
}

/** POST /guests/campaigns/:id/messages - recorded as each chat is opened. */
export interface GuestCampaignSendRequest {
  readonly customerId: string;
  readonly body: string;
}
