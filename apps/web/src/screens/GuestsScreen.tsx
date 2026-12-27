import { useState, type JSX } from 'react';
import { Cake, HeartHandshake, Megaphone, MessageCircle, QrCode as QrIcon, Search, Settings2, UsersRound } from 'lucide-react';
import {
  GUEST_MESSAGE_LABELS,
  type GuestMessageKind,
  type GuestRowDto,
  type GuestSegment,
  type GuestSettingsDto,
} from '@nayaro/shared';
import { Page, PageHeader } from '@/components/layout/Page';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { Tabs } from '@/components/ui/Tabs';
import { GuestCampaigns } from '@/features/guests/GuestCampaigns';
import { GuestMessageDialog, type MessageTarget } from '@/features/guests/GuestMessageDialog';
import { GuestQrCodes } from '@/features/guests/GuestQrCodes';
import { GuestSettingsPanel } from '@/features/guests/GuestSettingsPanel';
import { useGuestDetail, useGuestList, useGuestSettings } from '@/features/guests/useGuests';
import { formatPaisa } from '@/lib/money';

type View = 'list' | 'campaigns' | 'qr' | 'settings';

const SEGMENT_LABELS: Record<GuestSegment, string> = {
  today: 'Came today',
  missing: 'Missing you',
  birthdays: 'Birthdays',
  regulars: 'Regulars',
  all: 'Everyone',
};

const SEGMENT_HELP: Record<GuestSegment, string> = {
  today: 'Guests linked to a paid bill today. A thank-you keeps you in their chats.',
  missing: 'Guests who have stayed away about twice as long as usual.',
  birthdays: 'Birthdays in the next 7 days, by the calendar each guest celebrates.',
  regulars: 'Guests who meet your regulars rule (set under Sign-up and messages).',
  all: 'Everyone on your guest list.',
};

const EMPTY_TITLES: Record<GuestSegment, string> = {
  today: 'No guests linked to a bill today yet',
  missing: 'No one is overdue for a visit',
  birthdays: 'No birthdays in the next 7 days',
  regulars: 'No regulars yet',
  all: 'Your guest list is empty',
};

/** The message each list suggests first. */
function suggestedKind(segment: GuestSegment, guest: GuestRowDto): GuestMessageKind {
  if (segment === 'birthdays' || (guest.birthday !== null && guest.birthday.inDays <= 7)) return 'BIRTHDAY';
  if (segment === 'missing') return 'MISS_YOU';
  if (segment === 'today' || guest.daysSinceLastVisit === 0) return 'THANKS';
  return 'CUSTOM';
}

function lastVisitText(days: number | null): string {
  if (days === null) return 'No visits yet';
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${String(days)} days ago`;
}

function birthdayText(guest: GuestRowDto): string | null {
  if (guest.birthday === null) return null;
  const { inDays, label } = guest.birthday;
  if (inDays === 0) return `Today 🎂 (${label})`;
  if (inDays === 1) return `Tomorrow (${label})`;
  return inDays <= 30 ? `${label}, in ${String(inDays)} days` : label;
}

function sentText(at: string): string {
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function GuestsScreen(): JSX.Element {
  const [view, setView] = useState<View>('list');
  const settings = useGuestSettings();

  return (
    <Page>
      <PageHeader
        title="Guests"
        description="Who came, who is missing, whose birthday is coming - and a WhatsApp message for each."
      >
        <Tabs<View>
          label="Guest sections"
          value={view}
          onChange={setView}
          items={[
            { value: 'list', label: 'Guest list', icon: UsersRound },
            { value: 'campaigns', label: 'Campaigns', icon: Megaphone },
            { value: 'qr', label: 'Table QR codes', icon: QrIcon },
            { value: 'settings', label: 'Sign-up and messages', icon: Settings2 },
          ]}
        />
      </PageHeader>
      {settings.isPending ? (
        <LoadingState label="Loading guests" />
      ) : settings.isError ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : view === 'list' ? (
        <GuestList settings={settings.data} onSetup={() => setView('settings')} />
      ) : view === 'campaigns' ? (
        <GuestCampaigns settings={settings.data} />
      ) : view === 'qr' ? (
        <GuestQrCodes signupEnabled={settings.data.signupEnabled} />
      ) : (
        <GuestSettingsPanel settings={settings.data} />
      )}
    </Page>
  );
}

function GuestList({ settings, onSetup }: { settings: GuestSettingsDto; onSetup: () => void }): JSX.Element {
  const [segment, setSegment] = useState<GuestSegment>('today');
  const [search, setSearch] = useState('');
  const [messaging, setMessaging] = useState<{ guest: MessageTarget; kind: GuestMessageKind } | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const list = useGuestList(segment, search);

  const counts = list.data?.counts;
  const rows = list.data?.rows ?? [];

  return (
    <div className="flex flex-col gap-4">
      {!settings.signupEnabled && (counts?.all ?? 0) === 0 && (
        <Card className="flex flex-wrap items-center gap-4 p-5">
          <HeartHandshake aria-hidden className="text-accent" size={28} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Start your guest list</p>
            <p className="text-muted text-caption">
              Turn on sign-up, write your offer, then print a QR code for each table.
            </p>
          </div>
          <Button onClick={onSetup}>Set it up</Button>
        </Card>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Tabs<GuestSegment>
          label="Guest lists"
          className="min-w-0 flex-1"
          value={segment}
          onChange={setSegment}
          items={(['today', 'missing', 'birthdays', 'regulars', 'all'] as const).map((value) => ({
            value,
            label: SEGMENT_LABELS[value],
            ...(counts !== undefined ? { count: counts[value] } : {}),
          }))}
        />
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Find a guest</span>
          <Search aria-hidden size={16} className="text-muted-2 absolute top-1/2 left-3 -translate-y-1/2" />
          <Input
            className="pl-9"
            placeholder="Name or phone"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
        </label>
      </div>
      <p className="text-muted -mt-1 text-caption">
        {segment === 'regulars'
          ? `${String(settings.offers.regularVisits)} or more visits in the last ${String(settings.offers.regularWindowDays)} days. Change the rule under Sign-up and messages.`
          : SEGMENT_HELP[segment]}
      </p>

      {list.isPending ? (
        <LoadingState label="Loading guests" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={segment === 'birthdays' ? Cake : UsersRound}
          title={search.trim() ? 'No guest matches that' : EMPTY_TITLES[segment]}
          description={
            segment === 'today'
              ? 'Link a guest to a bill at billing, or let guests join from the table QR code.'
              : undefined
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-body">
            <thead className="text-muted border-border border-b text-caption">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Guest</th>
                <th className="px-4 py-2.5 font-semibold">Visits</th>
                <th className="px-4 py-2.5 font-semibold">Last visit</th>
                <th className="px-4 py-2.5 font-semibold">Birthday</th>
                <th className="px-4 py-2.5 font-semibold">Last message</th>
                <th className="px-4 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((guest) => (
                <tr key={guest.id} className="border-border border-b last:border-b-0">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="text-left font-semibold underline-offset-4 hover:underline"
                      onClick={() => {
                        setOpened(guest.id);
                      }}
                    >
                      {guest.name}
                    </button>
                    <div className="text-muted mt-0.5 flex flex-wrap items-center gap-1.5 text-caption">
                      {guest.phone ?? 'No phone'}
                      {guest.marketingOptIn ? <Badge tone="success">Offers OK</Badge> : <Badge>No offers</Badge>}
                      {guest.source === 'QR' && <Badge tone="accent">Joined by QR</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {guest.visits}
                    {guest.visitsLast30Days > 0 && (
                      <span className="text-muted text-caption"> · {guest.visitsLast30Days} this month</span>
                    )}
                    {guest.spentPaisa > 0 && <div className="text-muted text-caption">{formatPaisa(guest.spentPaisa)}</div>}
                  </td>
                  <td className="px-4 py-3">
                    {lastVisitText(guest.daysSinceLastVisit)}
                    {guest.usualGapDays !== null && (
                      <div className="text-muted text-caption">usually every {guest.usualGapDays} days</div>
                    )}
                  </td>
                  <td className="px-4 py-3">{birthdayText(guest) ?? <span className="text-muted-2">-</span>}</td>
                  <td className="px-4 py-3">
                    {guest.lastMessage ? (
                      <>
                        {GUEST_MESSAGE_LABELS[guest.lastMessage.kind]}
                        <div className="text-muted text-caption">{sentText(guest.lastMessage.at)}</div>
                      </>
                    ) : (
                      <span className="text-muted-2">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={MessageCircle}
                      disabled={guest.whatsappPhone === null}
                      title={guest.whatsappPhone === null ? 'No Nepali mobile number' : undefined}
                      onClick={() => {
                        setMessaging({ guest, kind: suggestedKind(segment, guest) });
                      }}
                    >
                      WhatsApp
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {messaging !== null && (
        <GuestMessageDialog
          guest={messaging.guest}
          suggestedKind={messaging.kind}
          settings={settings}
          onClose={() => {
            setMessaging(null);
          }}
        />
      )}
      {opened !== null && messaging === null && (
        <GuestDetail
          customerId={opened}
          onClose={() => {
            setOpened(null);
          }}
          onMessage={(guest) => {
            setMessaging({ guest, kind: suggestedKind(segment, guest) });
          }}
        />
      )}
    </div>
  );
}

function GuestDetail({
  customerId,
  onClose,
  onMessage,
}: {
  customerId: string;
  onClose: () => void;
  onMessage: (guest: GuestRowDto) => void;
}): JSX.Element {
  const detail = useGuestDetail(customerId);
  const guest = detail.data?.guest;
  return (
    <Modal
      open
      title={guest?.name ?? 'Guest'}
      {...(guest ? { description: `${guest.phone ?? 'No phone'} · joined ${new Date(guest.joinedAt).toLocaleDateString()}` } : {})}
      onClose={onClose}
      className="w-[min(620px,94vw)]"
      footer={
        guest ? (
          <Button
            icon={MessageCircle}
            disabled={guest.whatsappPhone === null}
            onClick={() => {
              onMessage(guest);
            }}
          >
            Message on WhatsApp
          </Button>
        ) : undefined
      }
    >
      <div className="p-5">
        {detail.isPending ? (
          <LoadingState label="Loading guest" />
        ) : detail.isError ? (
          <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
        ) : (
          <div className="flex flex-col gap-5">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Visits" value={String(detail.data.guest.visits)} />
              <Stat label="Spent" value={formatPaisa(detail.data.guest.spentPaisa)} />
              <Stat label="Last visit" value={lastVisitText(detail.data.guest.daysSinceLastVisit)} />
              <Stat label="Birthday" value={birthdayText(detail.data.guest) ?? 'Not given'} />
            </dl>
            <section>
              <h3 className="mb-2 font-semibold">Visits</h3>
              {detail.data.visits.length === 0 ? (
                <p className="text-muted text-caption">No paid bills linked yet.</p>
              ) : (
                <ul className="divide-border divide-y text-body">
                  {detail.data.visits.slice(0, 20).map((visit) => (
                    <li key={visit.businessDate} className="flex justify-between py-1.5 tabular-nums">
                      <span>{visit.businessDate}</span>
                      <span>{formatPaisa(visit.spentPaisa)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3 className="mb-2 font-semibold">Messages</h3>
              {detail.data.messages.length === 0 ? (
                <p className="text-muted text-caption">No messages yet.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {detail.data.messages.map((message) => (
                    <li key={message.id} className="border-border rounded-control border p-3">
                      <p className="text-muted text-caption">
                        {GUEST_MESSAGE_LABELS[message.kind]} · {new Date(message.at).toLocaleString()} · {message.staffName}
                      </p>
                      <p className="mt-1 line-clamp-3 text-[14px] whitespace-pre-wrap">{message.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="bg-neutral-tint rounded-control px-3 py-2">
      <dt className="text-muted text-caption">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}
