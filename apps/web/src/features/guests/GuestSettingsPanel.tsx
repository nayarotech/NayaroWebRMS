import { useState, type FormEvent, type JSX } from 'react';
import {
  DEFAULT_GUEST_TEMPLATES,
  GUEST_MESSAGE_KINDS,
  GUEST_MESSAGE_LABELS,
  GUEST_TEMPLATE_MAX_LENGTH,
  renderGuestMessage,
  type GuestMessageKind,
  type GuestOfferSettings,
  type GuestSettingsDto,
} from '@nayaro/shared';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Field, Input, Textarea } from '@/components/ui/Field';
import { InlineAlert } from '@/components/ui/States';
import { errorText, useUpdateGuestSettings } from './useGuests';

/**
 * The sign-up switch, the highlight guests see above the form, and the
 * message templates. If someone else saved first, the save is refused, the
 * stored settings reload underneath, and these edits stay on screen to save
 * again over them.
 */
export function GuestSettingsPanel({ settings }: { settings: GuestSettingsDto }): JSX.Element {
  const update = useUpdateGuestSettings();
  const [signupEnabled, setSignupEnabled] = useState(settings.signupEnabled);
  const [bannerTitle, setBannerTitle] = useState(settings.bannerTitle);
  const [bannerBody, setBannerBody] = useState(settings.bannerBody);
  const [templates, setTemplates] = useState<Record<GuestMessageKind, string>>({ ...settings.templates });
  const [saved, setSaved] = useState(false);
  // Offers as typed: percentages and counts, as text so a field can be empty while editing.
  const [offers, setOffers] = useState<Record<keyof GuestOfferSettings, string>>(() => offerText(settings.offers));
  const parsedOffers = parseOffers(offers);
  const offersChanged =
    parsedOffers !== null &&
    (Object.keys(parsedOffers) as (keyof GuestOfferSettings)[]).some((key) => parsedOffers[key] !== settings.offers[key]);

  const changedTemplates = Object.fromEntries(
    GUEST_MESSAGE_KINDS.filter((kind) => templates[kind].trim() !== settings.templates[kind].trim()).map((kind) => [
      kind,
      // Back to the built-in text: store nothing, so later improvements reach this restaurant too.
      templates[kind].trim() === DEFAULT_GUEST_TEMPLATES[kind] ? null : templates[kind].trim(),
    ]),
  ) as Partial<Record<GuestMessageKind, string | null>>;
  const dirty =
    signupEnabled !== settings.signupEnabled ||
    bannerTitle.trim() !== settings.bannerTitle ||
    bannerBody.trim() !== settings.bannerBody ||
    Object.keys(changedTemplates).length > 0 ||
    offersChanged;

  const save = (event: FormEvent): void => {
    event.preventDefault();
    setSaved(false);
    update.mutate(
      {
        expectedVersion: settings.version,
        signupEnabled,
        bannerTitle: bannerTitle.trim(),
        bannerBody: bannerBody.trim(),
        ...(Object.keys(changedTemplates).length > 0 ? { templates: changedTemplates } : {}),
        ...(offersChanged ? { offers: parsedOffers } : {}),
      },
      {
        onSuccess: () => {
          setSaved(true);
        },
      },
    );
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      <Card>
        <CardHeader
          title="Guest sign-up"
          description="When it is on, the menu a guest opens from a table QR code invites them to join your guest list."
        />
        <CardBody className="flex flex-col gap-4">
          <label className="flex items-center gap-3 text-body font-semibold">
            <input
              type="checkbox"
              className="accent-accent size-5"
              checked={signupEnabled}
              onChange={(event) => {
                setSignupEnabled(event.target.checked);
              }}
            />
            Invite guests to join from the menu
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Headline" hint="The first thing guests read, e.g. “10% off on your next visit”.">
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  required
                  maxLength={80}
                  aria-describedby={describedBy}
                  value={bannerTitle}
                  onChange={(event) => {
                    setBannerTitle(event.target.value);
                  }}
                />
              )}
            </Field>
            <Field label="A line under it (optional)" hint="e.g. “Plus a treat on your birthday.”">
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  maxLength={200}
                  aria-describedby={describedBy}
                  value={bannerBody}
                  onChange={(event) => {
                    setBannerBody(event.target.value);
                  }}
                />
              )}
            </Field>
          </div>
          <p className="text-muted-2 text-caption">
            Only promise what you will honour: the cashier applies offers by hand for now.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Guest offers at billing"
          description="The cashier sees which offer a guest can have and applies it in one tap. Leave a box at 0 to switch that offer off."
        />
        <CardBody className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-3">
            <PercentField
              label="Welcome offer"
              hint="Once, on the visit after a guest joins from the table QR code. Match your headline above."
              value={offers.welcomeOfferBp}
              onChange={(value) => setOffers((current) => ({ ...current, welcomeOfferBp: value }))}
            />
            <PercentField
              label="Birthday treat"
              hint="Once a year, within 7 days either side of the birthday."
              value={offers.birthdayOfferBp}
              onChange={(value) => setOffers((current) => ({ ...current, birthdayOfferBp: value }))}
            />
            <PercentField
              label="Regular guest"
              hint="On every bill while the guest is a regular."
              value={offers.regularOfferBp}
              onChange={(value) => setOffers((current) => ({ ...current, regularOfferBp: value }))}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-body">
            <span className="font-semibold">A regular is a guest with</span>
            <Input
              aria-label="Visits to count as a regular"
              className="w-16 text-center"
              inputMode="numeric"
              value={offers.regularVisits}
              onChange={(event) => setOffers((current) => ({ ...current, regularVisits: event.target.value }))}
            />
            <span>visits in the last</span>
            <Input
              aria-label="Days to count visits over"
              className="w-20 text-center"
              inputMode="numeric"
              value={offers.regularWindowDays}
              onChange={(event) => setOffers((current) => ({ ...current, regularWindowDays: event.target.value }))}
            />
            <span>days.</span>
          </div>
          {parsedOffers === null && (
            <InlineAlert tone="warning">
              Offers are 0 to 100%. A regular needs 2 to 50 visits over 7 to 365 days.
            </InlineAlert>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="WhatsApp messages"
          description={
            <>
              {'{name}'} becomes the guest’s first name and {'{restaurant}'} your restaurant’s name. Your name, address and
              map link are added at the end of every message.
            </>
          }
        />
        <CardBody className="flex flex-col gap-5">
          {GUEST_MESSAGE_KINDS.map((kind) => (
            <div key={kind} className="grid gap-3 lg:grid-cols-[1fr_1fr]">
              <Field label={GUEST_MESSAGE_LABELS[kind]}>
                {({ id }) => (
                  <>
                    <Textarea
                      id={id}
                      rows={3}
                      maxLength={GUEST_TEMPLATE_MAX_LENGTH}
                      value={templates[kind]}
                      onChange={(event) => {
                        setTemplates((current) => ({ ...current, [kind]: event.target.value }));
                      }}
                    />
                    {templates[kind].trim() !== DEFAULT_GUEST_TEMPLATES[kind] && (
                      <button
                        type="button"
                        className="text-accent-text self-start text-caption font-semibold underline-offset-4 hover:underline"
                        onClick={() => {
                          setTemplates((current) => ({ ...current, [kind]: DEFAULT_GUEST_TEMPLATES[kind] }));
                        }}
                      >
                        Use the built-in message
                      </button>
                    )}
                  </>
                )}
              </Field>
              <div aria-label={`${GUEST_MESSAGE_LABELS[kind]} preview`}>
                <p className="text-text-2 mb-1.5 text-caption font-semibold">Preview</p>
                <div className="bg-[#e7fbe0] rounded-card rounded-tl-none px-3.5 py-2.5 text-[13.5px] whitespace-pre-wrap text-[#111b21]">
                  {renderGuestMessage(templates[kind], 'Sita Sharma', settings.footer)}
                </div>
              </div>
            </div>
          ))}
          {settings.footer.address.trim().length === 0 && (
            <InlineAlert tone="warning">
              Your restaurant has no address yet, so messages end with only a map search. Add it in Settings.
            </InlineAlert>
          )}
        </CardBody>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={update.isPending} disabled={!dirty || parsedOffers === null}>
          Save changes
        </Button>
        {saved && !dirty && <span className="text-ok-fg text-caption font-semibold">Saved.</span>}
        {update.isError && (
          <span role="alert" className="text-danger text-caption font-semibold">
            {errorText(update.error, 'Could not save. Check your connection and try again.')}
          </span>
        )}
      </div>
    </form>
  );
}

function offerText(offers: GuestOfferSettings): Record<keyof GuestOfferSettings, string> {
  return {
    welcomeOfferBp: String(offers.welcomeOfferBp / 100),
    birthdayOfferBp: String(offers.birthdayOfferBp / 100),
    regularOfferBp: String(offers.regularOfferBp / 100),
    regularVisits: String(offers.regularVisits),
    regularWindowDays: String(offers.regularWindowDays),
  };
}

/** The typed offers as settings, or null when any is out of range. */
function parseOffers(text: Record<keyof GuestOfferSettings, string>): GuestOfferSettings | null {
  const percent = (value: string): number | null => {
    const number = Number(value.trim() === '' ? '0' : value);
    return Number.isFinite(number) && number >= 0 && number <= 100 ? Math.round(number * 100) : null;
  };
  const whole = (value: string, min: number, max: number): number | null => {
    const number = Number(value);
    return Number.isInteger(number) && number >= min && number <= max ? number : null;
  };
  const result = {
    welcomeOfferBp: percent(text.welcomeOfferBp),
    birthdayOfferBp: percent(text.birthdayOfferBp),
    regularOfferBp: percent(text.regularOfferBp),
    regularVisits: whole(text.regularVisits, 2, 50),
    regularWindowDays: whole(text.regularWindowDays, 7, 365),
  };
  return Object.values(result).some((value) => value === null) ? null : (result as GuestOfferSettings);
}

function PercentField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
}): JSX.Element {
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => (
        <div className="relative">
          <Input
            id={id}
            inputMode="decimal"
            aria-describedby={describedBy}
            className="pr-14"
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
          <span className="text-muted pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-caption">% off</span>
        </div>
      )}
    </Field>
  );
}
