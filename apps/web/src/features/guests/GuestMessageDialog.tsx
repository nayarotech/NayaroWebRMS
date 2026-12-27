import { useState, type JSX } from 'react';
import { MessageCircle } from 'lucide-react';
import {
  GUEST_MESSAGE_KINDS,
  GUEST_MESSAGE_LABELS,
  GUEST_TEMPLATE_MAX_LENGTH,
  PROMOTIONAL_KINDS,
  firstName,
  renderGuestMessage,
  whatsappLink,
  type GuestMessageKind,
  type GuestSettingsDto,
} from '@nayaro/shared';
import { Button } from '@/components/ui/Button';
import { Field, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { InlineAlert } from '@/components/ui/States';
import { errorText, useRecordGuestMessage } from './useGuests';

export interface MessageTarget {
  readonly id: string;
  readonly name: string;
  readonly whatsappPhone: string | null;
  readonly marketingOptIn: boolean;
}

/** The template with the guest's first name and the restaurant's name filled in, ready to edit. */
function draftFor(kind: GuestMessageKind, guestName: string, settings: GuestSettingsDto): string {
  return settings.templates[kind]
    .replaceAll('{name}', firstName(guestName))
    .replaceAll('{restaurant}', settings.footer.restaurantName);
}

/**
 * Write a WhatsApp message to one guest.
 *
 * Nothing is sent from here: "Open WhatsApp" opens a chat with the text typed
 * in (WhatsApp or WhatsApp Business, whichever the phone or computer has) and
 * the person presses send there. The message is recorded at that moment so
 * the list can show who was messaged and when.
 */
export function GuestMessageDialog({
  guest,
  suggestedKind,
  settings,
  onClose,
}: {
  guest: MessageTarget;
  suggestedKind: GuestMessageKind;
  settings: GuestSettingsDto;
  onClose: () => void;
}): JSX.Element {
  const allowed = (kind: GuestMessageKind): boolean => guest.marketingOptIn || !PROMOTIONAL_KINDS.has(kind);
  const initialKind = allowed(suggestedKind) ? suggestedKind : 'THANKS';
  const [kind, setKind] = useState<GuestMessageKind>(initialKind);
  const [text, setText] = useState(() => draftFor(initialKind, guest.name, settings));
  const [opened, setOpened] = useState(false);
  const record = useRecordGuestMessage();

  const message = renderGuestMessage(text, guest.name, settings.footer);
  const phone = guest.whatsappPhone;

  const open = (): void => {
    if (phone === null) return;
    // Opened before the request so the browser treats it as the click's own popup.
    window.open(whatsappLink(phone, message), '_blank', 'noopener,noreferrer');
    setOpened(true);
    record.mutate({ customerId: guest.id, kind, body: message });
  };

  return (
    <Modal
      open
      title={`Message ${guest.name}`}
      description="Opens WhatsApp with the message typed in. Check it and press send there."
      onClose={onClose}
      className="w-[min(560px,94vw)]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {opened ? 'Done' : 'Cancel'}
          </Button>
          <Button icon={MessageCircle} disabled={phone === null || text.trim().length === 0} onClick={open}>
            {opened ? 'Open WhatsApp again' : 'Open WhatsApp'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        {phone === null && (
          <InlineAlert tone="warning">This guest has no Nepali mobile number, so WhatsApp cannot open a chat.</InlineAlert>
        )}
        {!guest.marketingOptIn && (
          <InlineAlert tone="info">
            {firstName(guest.name)} has not agreed to offers, so only a thank-you message can be sent.
          </InlineAlert>
        )}
        <Field label="Message">
          {({ id }) => (
            <Select
              id={id}
              value={kind}
              onChange={(event) => {
                const next = event.target.value as GuestMessageKind;
                setKind(next);
                setText(draftFor(next, guest.name, settings));
              }}
            >
              {GUEST_MESSAGE_KINDS.map((option) => (
                <option key={option} value={option} disabled={!allowed(option)}>
                  {GUEST_MESSAGE_LABELS[option]}
                  {allowed(option) ? '' : ' (needs offer consent)'}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Text" hint="Add an offer here if you want to give one, e.g. “Show this for 10% off”.">
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              rows={4}
              maxLength={GUEST_TEMPLATE_MAX_LENGTH}
              aria-describedby={describedBy}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          )}
        </Field>
        <div>
          <p className="text-text-2 mb-1.5 text-caption font-semibold">What they will see</p>
          <div className="bg-[#e7fbe0] max-w-[92%] rounded-card rounded-tl-none px-3.5 py-2.5 text-[14px] whitespace-pre-wrap text-[#111b21] shadow-card">
            {message}
          </div>
        </div>
        {opened && record.isSuccess && (
          <InlineAlert tone="success">Saved to {firstName(guest.name)}’s history. Press send in WhatsApp.</InlineAlert>
        )}
        {record.isError && (
          <InlineAlert tone="danger">{errorText(record.error, 'WhatsApp opened, but the message was not saved to history.')}</InlineAlert>
        )}
      </div>
    </Modal>
  );
}
