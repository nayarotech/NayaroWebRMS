import { isNewTicketOverdue, ticketElapsedSeconds } from '@nayaro/shared';
import type { JSX } from 'react';
import type { KitchenTicket } from '@nayaro/shared';
import { AlarmClock, MessageSquareWarning } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { NEXT_STEP, type KotTransitions } from '../hooks/useKitchen';

export interface TicketCardProps {
  readonly ticket: KitchenTicket;
  /** Shared clock, so the whole board ticks together in one render. */
  readonly now: number;
  readonly fetchedAt: number;
  readonly alertMinutes: number;
  /** Omitted for roles that may watch the board but not move tickets. */
  readonly transitions?: KotTransitions;
}

/**
 * A ticket, as a cook reads it: across a hot room, at a glance, while holding
 * a pan. Compact, so a full board fits without scrolling.
 *
 * Table and timer share the top line, quantity leads every item because it is
 * the number that gets a dish wrong, and there is at most ONE action, named
 * after what the cook just did. No status dropdown: the button IS the state
 * machine, so an illegal move is not something the screen can express.
 */
export function TicketCard({ ticket, now, fetchedAt, alertMinutes, transitions }: TicketCardProps): JSX.Element {
  const elapsed = ticketElapsedSeconds(ticket.elapsedSeconds, fetchedAt, now);
  const urgent = isNewTicketOverdue(ticket.status, elapsed, alertMinutes);
  const step = NEXT_STEP[ticket.status];
  const moving = transitions?.isMoving(ticket.id) ?? false;
  const where = ticket.tableName ?? 'Takeaway';

  return (
    <article
      aria-label={`KOT ${String(ticket.kotNumber)}, ${where}, ${ticket.status.toLowerCase()}, ${formatElapsed(elapsed)}${urgent ? ', overdue' : ''}`}
      className={cn(
        'bg-surface mb-3 break-inside-avoid overflow-hidden rounded-card border',
        urgent ? 'border-status-payment animate-late border-2' : 'border-border-3',
      )}
    >
      <header className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-3.5 pt-3 pb-2">
        <div className="min-w-[7.5rem] flex-1">
          <p className="text-[21px] leading-[1.1] font-bold tracking-[-0.02em]">{where}</p>
          <p className="text-muted mt-1 font-serial text-[12.5px] font-medium">
            KOT <span className="text-text-2 font-semibold">{ticket.kotNumber}</span>
            <span aria-hidden> · </span>Order {ticket.orderNumber}
          </p>
        </div>
        <span
          className={cn(
            'font-serial flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-[19px] leading-none font-bold',
            urgent ? 'bg-status-payment text-on-status' : 'text-text-2 bg-surface-2',
          )}
          title={urgent ? `Waiting to start for ${String(alertMinutes)} minutes or more` : 'Time since this ticket was sent'}
        >
          {urgent && <AlarmClock size={16} aria-hidden />}
          {formatElapsed(elapsed)}
        </span>
      </header>

      <ul className="border-border border-t px-3.5">
        {ticket.items.map((item) => (
          <li key={item.id} className="border-border flex items-start gap-3 border-b py-2 last:border-b-0">
            <span className="font-serial text-text w-7 shrink-0 pt-px text-right text-[20px] leading-none font-bold">
              {item.quantity}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[16.5px] leading-tight font-semibold">{item.name}</p>
              {item.nameNp !== null && (
                <p lang="ne" className="text-muted mt-0.5 text-[14px] leading-tight">
                  {item.nameNp}
                </p>
              )}
              {item.note !== null && (
                <p className="border-warn/50 bg-warn/12 text-warn-fg mt-1.5 inline-flex items-center gap-1.5 rounded-control border px-1.5 py-0.5 text-[13.5px] font-semibold">
                  <MessageSquareWarning size={14} aria-hidden />
                  {item.note}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>

      {urgent && (
        <p className="text-status-payment px-3.5 pb-1 text-[13px] font-semibold">
          Not started after {alertMinutes} minutes
        </p>
      )}

      {step !== undefined && transitions !== undefined && (
        <div className="px-3 pt-1 pb-3">
          <Button
            size="lg"
            variant={ticket.status === 'READY' ? 'secondary' : 'primary'}
            className="w-full text-[15.5px]"
            loading={moving}
            disabled={moving}
            onClick={() => void transitions.move(ticket.id, step.target)}
          >
            {moving ? 'Saving…' : step.label}
          </Button>
        </div>
      )}
    </article>
  );
}

/** A served ticket, as one line in the side lane. */
export function ServedRow({ ticket }: { readonly ticket: KitchenTicket }): JSX.Element {
  const count = ticket.items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <li className="border-border border-b py-2 text-[14px] last:border-b-0">
      <p className="flex items-baseline justify-between gap-2">
        <span className="truncate font-semibold">{ticket.tableName ?? 'Takeaway'}</span>
        {ticket.servedAt !== null && (
          <span className="text-muted font-serial shrink-0 text-[12.5px]">{formatClock(ticket.servedAt)}</span>
        )}
      </p>
      <p className="text-muted font-serial text-[12.5px]">
        KOT {ticket.kotNumber} · {count} item{count === 1 ? '' : 's'}
      </p>
    </li>
  );
}

export function formatElapsed(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? `${String(hours)}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
