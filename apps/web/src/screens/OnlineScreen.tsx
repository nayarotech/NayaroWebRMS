import { useCallback, useState, type JSX } from 'react';
import { Link } from 'react-router';
import { Bike, Clock, ExternalLink, Inbox, MapPin, Phone, ShoppingBag, StickyNote } from 'lucide-react';
import type { OnlineOrderDto } from '@nayaro/shared';
import { Page, PageBody, PageHeader } from '@/components/layout/Page';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { Modal } from '@/components/ui/Modal';
import { Textarea } from '@/components/ui/Field';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { Segmented } from '@/components/ui/Tabs';
import { ApiRequestError } from '@/services/apiClient';
import { playNewTicketAlert } from '@/lib/alertSound';
import { formatRelative, formatTime } from '@/lib/dates';
import { formatPaisa } from '@/lib/money';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { OnlineSettingsPanel } from '@/features/online/OnlineSettingsPanel';
import { useDecideOnlineOrder, useOnlineOrders, useOnlineRealtime, useOnlineSettings } from '@/features/online/useOnline';

const DECLINE_REASONS = ['Too busy right now', 'A dish is sold out', 'Address is too far', 'Closing soon'] as const;

/**
 * Online orders: the incoming queue on the right (accept or decline, with a
 * sound when a guest orders), what was decided below, and the owner's
 * settings in their own tab.
 */
export function OnlineScreen(): JSX.Element {
  const { staff } = useAuth();
  const canManage = staff?.role === 'OWNER' || staff?.role === 'MANAGER';
  const [tab, setTab] = useState<'orders' | 'settings'>('orders');
  const [selected, setSelected] = useState<OnlineOrderDto | null>(null);
  const [declining, setDeclining] = useState<OnlineOrderDto | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);

  const pending = useOnlineOrders('pending');
  const recent = useOnlineOrders('recent', tab === 'orders');
  const settings = useOnlineSettings();
  const decide = useDecideOnlineOrder();
  useOnlineRealtime(useCallback(() => playNewTicketAlert(3), []));

  const accept = (order: OnlineOrderDto): void => {
    setNotice(null);
    decide.accept.mutate(order.id, {
      onSuccess: (result) => {
        setSelected(null);
        setNotice(
          result.sentToKitchen
            ? { tone: 'success', text: `Order #${pad(order.number)} accepted and sent to the kitchen as takeaway #${String(result.order.order?.orderNumber ?? '')}.` }
            : { tone: 'warning', text: `Order #${pad(order.number)} accepted, but it could not go to the kitchen automatically. Open it in Takeaway and send it.` },
        );
      },
      onError: (error) => setNotice({ tone: 'danger', text: messageOf(error) }),
    });
  };

  const online = settings.data?.settings;
  const status = !online
    ? null
    : !online.enabled
      ? { tone: 'neutral' as const, text: 'Online ordering is off' }
      : online.paused
        ? { tone: 'warning' as const, text: 'New orders paused' }
        : { tone: 'success' as const, text: 'Taking online orders' };

  return (
    <Page>
      <PageHeader
        title="Online orders"
        description="Pickup and delivery orders from your online ordering page."
        actions={
          <>
            {status && (
              <Badge tone={status.tone} dot>
                {status.text}
              </Badge>
            )}
            {canManage && (
              <Segmented
                label="Online section"
                value={tab}
                onChange={setTab}
                items={[
                  { value: 'orders', label: 'Orders' },
                  { value: 'settings', label: 'Settings' },
                ]}
              />
            )}
          </>
        }
      />
      <PageBody>
        {tab === 'settings' && canManage ? (
          <OnlineSettingsPanel />
        ) : (
          <>
            {notice && (
              <InlineAlert tone={notice.tone} onDismiss={() => setNotice(null)}>
                {notice.text}
              </InlineAlert>
            )}
            {online && !online.enabled && canManage && (
              <InlineAlert tone="info">
                Online ordering is off.{' '}
                <button type="button" className="underline underline-offset-2" onClick={() => setTab('settings')}>
                  Open Settings
                </button>{' '}
                to choose your dishes, delivery area and hours, then turn it on.
              </InlineAlert>
            )}

            <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_400px]">
              {/* Incoming first on small screens: it is the thing that needs a decision. */}
              <section className="xl:order-2">
                <Card className="xl:sticky xl:top-4">
                  <header className="border-border flex items-center gap-3 border-b px-5 py-4">
                    <h2 className="flex-1 text-heading font-extrabold">Incoming orders</h2>
                    {(pending.data?.orders.length ?? 0) > 0 && (
                      <span className="bg-danger grid min-w-7 place-items-center rounded-full px-2 py-0.5 text-body font-extrabold text-white">
                        {pending.data?.orders.length}
                      </span>
                    )}
                  </header>
                  <div className="flex flex-col gap-3 p-4">
                    {pending.isPending ? (
                      <LoadingState label="Checking for orders…" />
                    ) : pending.data === undefined ? (
                      <ErrorState error={pending.error} onRetry={() => void pending.refetch()} />
                    ) : pending.data.orders.length === 0 ? (
                      <EmptyState icon={Inbox} title="No new orders" description="New orders appear here with a sound." className="py-10" />
                    ) : (
                      pending.data.orders.map((order) => (
                        <IncomingCard
                          key={order.id}
                          order={order}
                          busy={decide.accept.isPending && decide.accept.variables === order.id}
                          onOpen={() => setSelected(order)}
                          onAccept={() => accept(order)}
                          onDecline={() => setDeclining(order)}
                        />
                      ))
                    )}
                  </div>
                </Card>
              </section>

              <section className="xl:order-1">
                <Card>
                  <header className="border-border border-b px-5 py-4">
                    <h2 className="text-heading font-extrabold">Last 3 days</h2>
                    <p className="text-muted text-caption">Accepted orders are in Takeaway and the kitchen like any other order.</p>
                  </header>
                  {recent.isPending ? (
                    <LoadingState />
                  ) : (recent.data?.orders.length ?? 0) === 0 ? (
                    <EmptyState icon={ShoppingBag} title="No online orders yet" className="py-12" />
                  ) : (
                    <ul className="divide-border divide-y">
                      {recent.data?.orders.map((order) => (
                        <li key={order.id}>
                          <button
                            type="button"
                            onClick={() => setSelected(order)}
                            className="hover:bg-surface-2 flex w-full items-center gap-4 px-5 py-4 text-left"
                          >
                            <FulfilmentIcon order={order} />
                            <div className="min-w-0 flex-1">
                              <p className="text-heading font-extrabold">
                                #{pad(order.number)} <span className="text-text-2 font-semibold">{order.customerName}</span>
                              </p>
                              <p className="text-muted truncate text-body">{summary(order)}</p>
                            </div>
                            <div className="text-right">
                              <StatusBadge order={order} />
                              <p className="text-muted-2 mt-1 text-caption">{formatRelative(order.createdAt)}</p>
                            </div>
                            <span className="w-24 text-right font-mono text-heading font-bold tabular-nums">{formatPaisa(order.totalPaisa)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </section>
            </div>
          </>
        )}
      </PageBody>

      <Drawer
        open={selected !== null}
        title={selected ? `Order #${pad(selected.number)}` : ''}
        description={selected ? `${selected.fulfilment === 'DELIVERY' ? 'Delivery' : 'Pickup'} · placed ${formatTime(selected.createdAt)}` : undefined}
        onClose={() => setSelected(null)}
        footer={
          selected?.status === 'PENDING' ? (
            <div className="grid w-full grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" onClick={() => setDeclining(selected)}>
                Decline
              </Button>
              <Button size="lg" loading={decide.accept.isPending} onClick={() => accept(selected)}>
                Accept
              </Button>
            </div>
          ) : undefined
        }
      >
        {selected && <OrderDetail order={selected} />}
      </Drawer>

      <DeclineDialog
        order={declining}
        busy={decide.decline.isPending}
        onClose={() => setDeclining(null)}
        onConfirm={(reason) => {
          if (!declining) return;
          const order = declining;
          decide.decline.mutate(
            { id: order.id, reason },
            {
              onSuccess: () => {
                setDeclining(null);
                setSelected(null);
                setNotice({ tone: 'success', text: `Order #${pad(order.number)} declined. The guest sees your reason.` });
              },
              onError: (error) => setNotice({ tone: 'danger', text: messageOf(error) }),
            },
          );
        }}
      />
    </Page>
  );
}

function IncomingCard({
  order,
  busy,
  onOpen,
  onAccept,
  onDecline,
}: {
  order: OnlineOrderDto;
  busy: boolean;
  onOpen: () => void;
  onAccept: () => void;
  onDecline: () => void;
}): JSX.Element {
  return (
    <article className="border-warn/40 bg-warn/5 animate-rise rounded-control border p-4">
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <div className="flex items-center gap-2">
          <p className="flex-1 text-title font-extrabold">#{pad(order.number)}</p>
          <span className="bg-text text-surface rounded-full px-3 py-1 text-caption font-bold">
            {order.fulfilment === 'DELIVERY' ? 'Delivery' : 'Pickup'}
          </span>
        </div>
        <p className="mt-1 text-body font-semibold">{order.customerName}</p>
        <p className="text-text-2 mt-1 text-body">{summary(order)}</p>
        <div className="text-muted mt-2 flex items-center gap-2 text-body">
          <span className="flex-1">
            {order.distanceMeters !== null && `${(order.distanceMeters / 1000).toFixed(1)} km · `}
            {formatTime(order.createdAt)}
          </span>
          <span className="text-text font-mono text-title font-extrabold tabular-nums">{formatPaisa(order.totalPaisa)}</span>
        </div>
        {order.note && (
          <p className="text-warn-fg mt-2 flex items-start gap-1.5 text-body font-semibold">
            <StickyNote size={15} className="mt-0.5 shrink-0" aria-hidden /> {order.note}
          </p>
        )}
      </button>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <Button variant="secondary" size="lg" onClick={onDecline} disabled={busy}>
          Decline
        </Button>
        <Button size="lg" onClick={onAccept} loading={busy}>
          Accept
        </Button>
      </div>
    </article>
  );
}

function OrderDetail({ order }: { order: OnlineOrderDto }): JSX.Element {
  const mapsLink =
    order.deliveryLat !== null && order.deliveryLng !== null
      ? `https://www.google.com/maps/search/?api=1&query=${String(order.deliveryLat)},${String(order.deliveryLng)}`
      : null;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge order={order} />
        <Badge tone="warning">Unpaid · cash on {order.fulfilment === 'DELIVERY' ? 'delivery' : 'pickup'}</Badge>
      </div>
      {order.status === 'DECLINED' && order.declineReason && (
        <InlineAlert tone="danger">Declined: {order.declineReason}</InlineAlert>
      )}
      {order.order && (
        <div className="bg-surface-2 border-border flex items-center gap-3 rounded-control border px-4 py-3">
          <p className="flex-1 text-body">
            Takeaway <b>#{order.order.orderNumber}</b> · {order.order.status.toLowerCase()}
          </p>
          <Link to={`/orders/${order.order.id}`} className="text-accent text-body font-bold hover:underline">
            Open order
          </Link>
          <Link to={`/billing/${order.order.id}`} className="text-accent text-body font-bold hover:underline">
            Bill
          </Link>
        </div>
      )}

      <section>
        <h3 className="text-muted mb-2 text-caption font-bold tracking-wide uppercase">Items</h3>
        <ul className="divide-border divide-y">
          {order.lines.map((line) => (
            <li key={line.menuItemId} className="flex items-center gap-3 py-2.5 text-heading">
              <span className="w-10 font-mono font-extrabold">×{line.quantity}</span>
              <span className="flex-1 font-semibold">{line.name}</span>
              <span className="font-mono tabular-nums">{formatPaisa(line.quantity * line.unitPricePaisa)}</span>
            </li>
          ))}
        </ul>
        <div className="border-border mt-2 flex flex-col gap-1.5 border-t pt-3 text-body">
          <Row label="Items" value={formatPaisa(order.subtotalPaisa)} />
          {order.fulfilment === 'DELIVERY' && (
            <Row label="Delivery fee" value={order.deliveryFeePaisa === 0 ? 'Free' : formatPaisa(order.deliveryFeePaisa)} />
          )}
          <div className="flex items-baseline justify-between pt-1">
            <span className="text-title font-extrabold">Total</span>
            <span className="font-mono text-title font-extrabold tabular-nums">{formatPaisa(order.totalPaisa)}</span>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2.5">
        <h3 className="text-muted text-caption font-bold tracking-wide uppercase">Customer</h3>
        <p className="text-heading font-bold">{order.customerName}</p>
        <a href={`tel:${order.customerPhone}`} className="text-accent inline-flex items-center gap-2 text-heading font-bold">
          <Phone size={17} aria-hidden /> {order.customerPhone}
        </a>
        {order.deliveryAddress && (
          <p className="flex items-start gap-2 text-body">
            <MapPin size={17} aria-hidden className="text-accent mt-0.5 shrink-0" />
            <span>
              {order.deliveryAddress}
              {order.distanceMeters !== null && <span className="text-muted"> · {(order.distanceMeters / 1000).toFixed(1)} km away</span>}
            </span>
          </p>
        )}
        {mapsLink && (
          <a href={mapsLink} target="_blank" rel="noreferrer" className="text-accent inline-flex items-center gap-1.5 text-body font-bold hover:underline">
            <ExternalLink size={15} aria-hidden /> Open the pin in Google Maps
          </a>
        )}
        {order.note && (
          <p className="bg-warn/8 border-warn/30 text-warn-fg flex items-start gap-2 rounded-control border px-3 py-2 text-body font-semibold">
            <StickyNote size={16} className="mt-0.5 shrink-0" aria-hidden /> {order.note}
          </p>
        )}
      </section>

      <section>
        <h3 className="text-muted mb-1.5 text-caption font-bold tracking-wide uppercase">History</h3>
        <p className="text-body">
          <Clock size={14} className="text-muted mr-1.5 inline" aria-hidden />
          {formatTime(order.createdAt)} · placed by the guest
        </p>
        {order.decidedAt && (
          <p className="text-body">
            <Clock size={14} className="text-muted mr-1.5 inline" aria-hidden />
            {formatTime(order.decidedAt)} · {order.status === 'ACCEPTED' ? 'accepted' : 'declined'} by {order.decidedBy ?? 'staff'}
          </p>
        )}
      </section>
    </div>
  );
}

function DeclineDialog({
  order,
  busy,
  onClose,
  onConfirm,
}: {
  order: OnlineOrderDto | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}): JSX.Element {
  const [reason, setReason] = useState('');
  const valid = reason.trim().length >= 2;
  return (
    <Modal
      open={order !== null}
      title={order ? `Decline order #${pad(order.number)}?` : 'Decline order'}
      description="The guest sees this reason on their order page."
      onClose={() => {
        setReason('');
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep order
          </Button>
          <Button
            variant="danger"
            disabled={!valid}
            loading={busy}
            onClick={() => {
              onConfirm(reason.trim());
              setReason('');
            }}
          >
            Decline order
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        {DECLINE_REASONS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setReason(option)}
            className={cn(
              'rounded-full border px-3.5 py-2 text-body font-semibold',
              reason === option ? 'border-accent bg-accent text-white' : 'border-border-2 hover:border-accent/50',
            )}
          >
            {option}
          </button>
        ))}
      </div>
      <Textarea className="mt-3" value={reason} maxLength={200} placeholder="Or write a reason…" onChange={(event) => setReason(event.target.value)} />
    </Modal>
  );
}

function StatusBadge({ order }: { order: OnlineOrderDto }): JSX.Element {
  if (order.status === 'PENDING') return <Badge tone="danger">Waiting for you</Badge>;
  if (order.status === 'DECLINED') return <Badge tone="neutral">Declined</Badge>;
  if (order.order?.status === 'PAID') return <Badge tone="success">Paid</Badge>;
  if (order.order?.status === 'VOID') return <Badge tone="neutral">Cancelled</Badge>;
  return <Badge tone="accent">Accepted</Badge>;
}

function FulfilmentIcon({ order }: { order: OnlineOrderDto }): JSX.Element {
  const Icon = order.fulfilment === 'DELIVERY' ? Bike : ShoppingBag;
  return (
    <span className="bg-accent/10 text-accent grid size-11 shrink-0 place-items-center rounded-full" title={order.fulfilment === 'DELIVERY' ? 'Delivery' : 'Pickup'}>
      <Icon size={20} aria-hidden />
    </span>
  );
}

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="text-muted flex justify-between">
      <span>{label}</span>
      <span className="font-mono tabular-nums">{value}</span>
    </div>
  );
}

const pad = (n: number): string => String(n).padStart(4, '0');
const summary = (order: OnlineOrderDto): string => order.lines.map((line) => `${line.name} ×${String(line.quantity)}`).join(', ');
const messageOf = (error: unknown): string =>
  error instanceof ApiRequestError || error instanceof Error ? error.message : 'Something went wrong. Try again.';
