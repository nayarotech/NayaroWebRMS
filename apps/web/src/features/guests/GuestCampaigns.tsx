import { useState, type JSX } from 'react';
import { Check, Megaphone, MessageCircle } from 'lucide-react';
import {
  GUEST_MESSAGE_KINDS,
  GUEST_MESSAGE_LABELS,
  GUEST_TEMPLATE_MAX_LENGTH,
  renderGuestMessage,
  whatsappLink,
  type GuestCampaignRecipient,
  type GuestMessageKind,
  type GuestSettingsDto,
} from '@nayaro/shared';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Field, Select, Textarea } from '@/components/ui/Field';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { cn } from '@/lib/utils';
import {
  errorText,
  useCreateGuestCampaign,
  useGuestCampaign,
  useGuestCampaigns,
  useRecordCampaignMessage,
} from './useGuests';

const CAMPAIGN_KINDS = GUEST_MESSAGE_KINDS.filter((kind) => kind !== 'THANKS');

const shortDate = (at: string): string =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Festival and offer messages to every guest who agreed to offers.
 *
 * WhatsApp opens one chat at a time from a link, so a campaign is a list to
 * work through: one tap opens the next guest's chat with the message typed in,
 * press send in WhatsApp, come back, tap again. Progress is saved, so it can
 * be finished later or by someone else.
 */
export function GuestCampaigns({ settings }: { settings: GuestSettingsDto }): JSX.Element {
  const campaigns = useGuestCampaigns();
  const [composing, setComposing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  if (openId !== null) {
    return (
      <CampaignRunner
        campaignId={openId}
        settings={settings}
        onBack={() => {
          setOpenId(null);
        }}
      />
    );
  }
  if (campaigns.isPending) return <LoadingState label="Loading campaigns" />;
  if (campaigns.isError) return <ErrorState error={campaigns.error} onRetry={() => void campaigns.refetch()} />;
  const { reachable } = campaigns.data;

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader
          title="Send to everyone"
          description={`Dashain, Tihar, new year or an offer: one message for the ${String(reachable)} ${reachable === 1 ? 'guest' : 'guests'} who agreed to offers and have a mobile number.`}
          actions={
            !composing && reachable > 0 ? (
              <Button icon={Megaphone} onClick={() => setComposing(true)}>
                New campaign
              </Button>
            ) : undefined
          }
        />
        {composing && (
          <CardBody>
            <Composer
              settings={settings}
              onCancel={() => setComposing(false)}
              onCreated={(id) => {
                setComposing(false);
                setOpenId(id);
              }}
            />
          </CardBody>
        )}
        {reachable === 0 && (
          <CardBody>
            <p className="text-muted text-body">
              No guest has agreed to offers yet. Guests agree when they join from the table QR code.
            </p>
          </CardBody>
        )}
      </Card>

      {campaigns.data.campaigns.length === 0 ? (
        !composing && <EmptyState icon={Megaphone} title="No campaigns yet" description="Your sent campaigns and their progress show here." />
      ) : (
        <Card>
          <CardHeader title="Campaigns" />
          <ul className="divide-border divide-y">
            {campaigns.data.campaigns.map((campaign) => (
              <li key={campaign.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{GUEST_MESSAGE_LABELS[campaign.kind]}</p>
                  <p className="text-muted truncate text-caption">
                    {shortDate(campaign.createdAt)} · {campaign.staffName} · {campaign.template}
                  </p>
                </div>
                <span className="text-muted text-caption tabular-nums">
                  {campaign.sent} of {reachable} sent
                </span>
                <Button size="sm" variant="secondary" onClick={() => setOpenId(campaign.id)}>
                  {campaign.sent >= reachable ? 'View' : 'Continue'}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Composer({
  settings,
  onCancel,
  onCreated,
}: {
  settings: GuestSettingsDto;
  onCancel: () => void;
  onCreated: (campaignId: string) => void;
}): JSX.Element {
  const [kind, setKind] = useState<GuestMessageKind>('DASHAIN');
  const [template, setTemplate] = useState(settings.templates.DASHAIN);
  const create = useCreateGuestCampaign();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate({ kind, template: template.trim() }, { onSuccess: (detail) => onCreated(detail.campaign.id) });
      }}
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Field label="Occasion">
            {({ id }) => (
              <Select
                id={id}
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as GuestMessageKind;
                  setKind(next);
                  setTemplate(settings.templates[next]);
                }}
              >
                {CAMPAIGN_KINDS.map((option) => (
                  <option key={option} value={option}>
                    {GUEST_MESSAGE_LABELS[option]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Message" hint="{name} becomes each guest’s first name. Add an offer if you are giving one.">
            {({ id, describedBy }) => (
              <Textarea
                id={id}
                rows={5}
                maxLength={GUEST_TEMPLATE_MAX_LENGTH}
                aria-describedby={describedBy}
                value={template}
                onChange={(event) => setTemplate(event.target.value)}
              />
            )}
          </Field>
        </div>
        <div>
          <p className="text-text-2 mb-1.5 text-caption font-semibold">Preview</p>
          <div className="bg-[#e7fbe0] rounded-card rounded-tl-none px-3.5 py-2.5 text-[14px] whitespace-pre-wrap text-[#111b21]">
            {renderGuestMessage(template, 'Sita Sharma', settings.footer)}
          </div>
        </div>
      </div>
      {create.isError && <InlineAlert tone="danger">{errorText(create.error, 'Could not start the campaign.')}</InlineAlert>}
      <div className="flex gap-2">
        <Button type="submit" loading={create.isPending} disabled={template.trim().length === 0}>
          Start sending
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function CampaignRunner({
  campaignId,
  settings,
  onBack,
}: {
  campaignId: string;
  settings: GuestSettingsDto;
  onBack: () => void;
}): JSX.Element {
  const detail = useGuestCampaign(campaignId);
  const record = useRecordCampaignMessage(campaignId);
  // Opened in this session, so the list moves on before the refetch lands.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  if (detail.isPending) return <LoadingState label="Loading campaign" />;
  if (detail.isError) return <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />;
  const { campaign, recipients } = detail.data;
  const isSent = (row: GuestCampaignRecipient): boolean => row.sentAt !== null || opened.has(row.customerId);
  const sent = recipients.filter(isSent).length;
  const next = recipients.find((row) => !isSent(row));

  const open = (row: GuestCampaignRecipient): void => {
    const body = renderGuestMessage(campaign.template, row.name, settings.footer);
    window.open(whatsappLink(row.whatsappPhone, body), '_blank', 'noopener,noreferrer');
    setOpened((current) => new Set(current).add(row.customerId));
    record.mutate({ customerId: row.customerId, body });
  };

  return (
    <Card>
      <CardHeader
        title={`${GUEST_MESSAGE_LABELS[campaign.kind]} campaign`}
        description={`Started ${shortDate(campaign.createdAt)} by ${campaign.staffName}.`}
        actions={
          <Button variant="ghost" onClick={onBack}>
            All campaigns
          </Button>
        }
      />
      <CardBody className="flex flex-col gap-4">
        <div>
          <div className="mb-1.5 flex justify-between text-caption font-semibold">
            <span>
              {sent} of {recipients.length} sent
            </span>
            {next === undefined && <span className="text-ok-fg">All done 🎉</span>}
          </div>
          <div className="bg-neutral-tint h-2 overflow-hidden rounded-full">
            <div
              className="bg-accent h-full rounded-full transition-[width]"
              style={{ width: `${String(recipients.length === 0 ? 100 : Math.round((sent / recipients.length) * 100))}%` }}
            />
          </div>
        </div>

        {next !== undefined && (
          <div className="bg-accent-soft flex flex-wrap items-center gap-3 rounded-card p-4">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Next: {next.name}</p>
              <p className="text-muted text-caption">Opens WhatsApp with the message typed in. Press send there, then come back.</p>
            </div>
            <Button icon={MessageCircle} size="lg" onClick={() => open(next)}>
              Open WhatsApp
            </Button>
          </div>
        )}
        {record.isError && (
          <InlineAlert tone="danger">{errorText(record.error, 'WhatsApp opened, but it was not saved to the campaign.')}</InlineAlert>
        )}

        <ul className="divide-border divide-y">
          {recipients.map((row) => (
            <li key={row.customerId} className="flex items-center gap-3 py-2">
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-full',
                  isSent(row) ? 'bg-ok/15 text-ok-fg' : 'bg-neutral-tint text-muted-2',
                )}
              >
                {isSent(row) ? <Check size={14} aria-label="Sent" /> : null}
              </span>
              <span className={cn('min-w-0 flex-1', isSent(row) && 'text-muted')}>{row.name}</span>
              <Button size="sm" variant={isSent(row) ? 'ghost' : 'secondary'} onClick={() => open(row)}>
                {isSent(row) ? 'Open again' : 'Open'}
              </Button>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
