import { useState, type FormEvent, type JSX } from 'react';
import { Gift, UserPlus, X } from 'lucide-react';
import { GUEST_OFFER_LABELS, normalizeNepaliMobile, type OrderGuestResponse } from '@nayaro/shared';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { cn } from '@/lib/utils';
import { errorText, useCreateGuest, useGuestLookup, useGuestOffer, useOrderGuest, useSetOrderGuest } from './useGuests';

/**
 * Which guest this bill belongs to, so the visit counts.
 *
 * Guests who joined at this table show up first as suggestions: the cashier
 * checks the last digits with the guest and attaches them in one tap. Anyone
 * else can be found by phone or name, or added with two fields.
 */
export function GuestBillPanel({ orderId, billed }: { orderId: string; billed: boolean }): JSX.Element | null {
  const order = useOrderGuest(orderId);
  const attach = useSetOrderGuest(orderId);
  const [query, setQuery] = useState('');
  const lookup = useGuestLookup(query);
  const [adding, setAdding] = useState(false);

  if (!order.isSuccess) return null;
  const { guest, suggestions, offers, appliedOffer } = order.data;
  const offerReady = appliedOffer === null && offers.some((offer) => offer.available);

  return (
    <details
      className="border-border-3 group mt-4 rounded-card border"
      open={(guest === null && suggestions.length > 0) || (!billed && offerReady) || appliedOffer !== null}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] font-semibold">
        Guest
        <span className="text-muted truncate text-[12.5px] font-medium">
          {guest !== null
            ? appliedOffer !== null
              ? `${guest.name} · ${GUEST_OFFER_LABELS[appliedOffer.kind]} ${String(appliedOffer.discountBp / 100)}%`
              : offerReady && !billed
                ? `${guest.name} · offer available 🎁`
                : guest.name
            : suggestions.length > 0
              ? `${String(suggestions.length)} checked in at this table`
              : 'Link a guest so the visit counts'}
        </span>
      </summary>
      <div className="border-border flex flex-col gap-3 border-t p-4">
        {attach.isError && (
          <p role="alert" className="text-danger text-caption font-semibold">
            {errorText(attach.error, 'Could not link the guest. Try again.')}
          </p>
        )}

        {guest !== null ? (
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold">{guest.name}</p>
              <p className="text-muted text-caption">
                {guest.phone ?? 'No phone'} · {guest.visits === 1 ? '1 visit' : `${String(guest.visits)} visits`}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              icon={X}
              loading={attach.isPending}
              disabled={appliedOffer !== null}
              title={appliedOffer !== null ? 'Remove the offer first' : undefined}
              onClick={() => {
                attach.mutate(null);
              }}
            >
              Remove
            </Button>
          </div>
        ) : null}
        {guest !== null && offers.length > 0 && (
          <GuestOffers orderId={orderId} offers={offers} appliedOffer={appliedOffer} billed={billed} />
        )}
        {guest === null && (
          <>
            {suggestions.length > 0 && (
              <ul className="flex flex-col gap-2">
                {suggestions.map((suggestion) => (
                  <li
                    key={suggestion.checkInId}
                    className="bg-accent-soft flex items-center justify-between gap-3 rounded-control px-3 py-2"
                  >
                    <div>
                      <p className="font-semibold">{suggestion.name}</p>
                      <p className="text-muted text-caption">
                        Phone ending {suggestion.phoneHint ?? '-'} · checked in {String(suggestion.minutesAgo)} min ago
                      </p>
                    </div>
                    <Button
                      size="sm"
                      loading={attach.isPending && attach.variables === suggestion.customerId}
                      onClick={() => {
                        attach.mutate(suggestion.customerId);
                      }}
                    >
                      Link
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <Input
              aria-label="Find a guest by phone or name"
              placeholder="Find by phone or name"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
            {query.trim().length >= 2 && lookup.data !== undefined && (
              <ul className="flex flex-col gap-1">
                {lookup.data.matches.length === 0 && <li className="text-muted text-caption">No guest found.</li>}
                {lookup.data.matches.map((match) => (
                  <li key={match.id} className="flex items-center justify-between gap-3 py-1">
                    <span>
                      <span className="font-semibold">{match.name}</span>{' '}
                      <span className="text-muted text-caption">
                        {match.phone ?? 'No phone'} · {match.visits} visits
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={attach.isPending && attach.variables === match.id}
                      onClick={() => {
                        attach.mutate(match.id, { onSuccess: () => setQuery('') });
                      }}
                    >
                      Link
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {adding ? (
              <QuickAdd
                initialPhone={normalizeNepaliMobile(query) ?? ''}
                onCancel={() => {
                  setAdding(false);
                }}
                onAdded={(customerId) => {
                  setAdding(false);
                  setQuery('');
                  attach.mutate(customerId);
                }}
              />
            ) : (
              <Button
                size="sm"
                variant="ghost"
                icon={UserPlus}
                className="self-start"
                onClick={() => {
                  setAdding(true);
                }}
              >
                Add a new guest
              </Button>
            )}
          </>
        )}
      </div>
    </details>
  );
}

function QuickAdd({
  initialPhone,
  onCancel,
  onAdded,
}: {
  initialPhone: string;
  onCancel: () => void;
  onAdded: (customerId: string) => void;
}): JSX.Element {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState(initialPhone);
  const create = useCreateGuest();

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    create.mutate({ name: name.trim(), phone }, { onSuccess: (guest) => onAdded(guest.id) });
  };

  return (
    <form onSubmit={submit} className="border-border flex flex-col gap-2 rounded-control border p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Input
          aria-label="Guest name"
          placeholder="Name"
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <Input
          aria-label="Mobile number"
          placeholder="98XXXXXXXX"
          type="tel"
          inputMode="tel"
          required
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
      </div>
      <p className="text-muted-2 text-caption">
        Added by staff, so no offers are sent until the guest joins with the QR code and agrees.
      </p>
      {create.isError && (
        <p role="alert" className="text-danger text-caption font-semibold">
          {errorText(create.error, 'Could not add the guest.')}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={create.isPending}>
          Add and link
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The owner's guest offers, and which this guest can have on this bill. */
function GuestOffers({
  orderId,
  offers,
  appliedOffer,
  billed,
}: {
  orderId: string;
  offers: OrderGuestResponse['offers'];
  appliedOffer: OrderGuestResponse['appliedOffer'];
  billed: boolean;
}): JSX.Element {
  const offer = useGuestOffer(orderId);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-text-2 flex items-center gap-1.5 text-caption font-semibold">
        <Gift aria-hidden size={14} /> Guest offers
      </p>
      <ul className="flex flex-col gap-1.5">
        {offers.map((row) => {
          const applied = appliedOffer?.kind === row.kind;
          return (
            <li
              key={row.kind}
              className={cn(
                'flex items-center justify-between gap-3 rounded-control px-3 py-2',
                applied ? 'bg-ok/12' : row.available ? 'bg-accent-soft' : 'bg-neutral-tint',
              )}
            >
              <div className="min-w-0">
                <p className={cn('font-semibold', !row.available && !applied && 'text-muted')}>
                  {GUEST_OFFER_LABELS[row.kind]} · {row.discountBp / 100}% off
                </p>
                <p className="text-muted text-caption">{applied ? 'On this bill.' : row.note}</p>
              </div>
              {!billed &&
                (applied ? (
                  <Button size="sm" variant="ghost" loading={offer.isPending} onClick={() => offer.mutate(null)}>
                    Remove
                  </Button>
                ) : (
                  row.available &&
                  appliedOffer === null && (
                    <Button
                      size="sm"
                      loading={offer.isPending && offer.variables === row.kind}
                      onClick={() => offer.mutate(row.kind)}
                    >
                      Apply
                    </Button>
                  )
                ))}
            </li>
          );
        })}
      </ul>
      {offer.isError && (
        <p role="alert" className="text-danger text-caption font-semibold">
          {errorText(offer.error, 'Could not change the offer. Try again.')}
        </p>
      )}
    </div>
  );
}
