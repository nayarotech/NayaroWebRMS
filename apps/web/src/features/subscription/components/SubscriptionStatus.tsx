import type { JSX } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, Clock, Lock, X } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { formatDate } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useDismissTrialNotice, useSubscriptionSummary } from '../hooks/useSubscription';

function daysLabel(days: number): string {
  if (days <= 0) return 'ends today';
  return `${String(days)} day${days === 1 ? '' : 's'} left`;
}

/**
 * The header's plan indicator. Shown only when there is something to know:
 * a trial counting down, a payment being checked, or a payment overdue.
 * Owners can open their subscription from it; other staff just see it.
 */
export function SubscriptionIndicator(): JSX.Element | null {
  const { data } = useSubscriptionSummary();
  const isOwner = useAuthStore((state) => state.staff?.role === 'OWNER');
  if (data === undefined) return null;

  let label: string | null = null;
  let title = '';
  let tone: 'trial' | 'warn' = 'trial';
  if (data.isTrial && data.access === 'FULL' && data.trialDaysLeft !== null) {
    label = `Full access · ${daysLabel(data.trialDaysLeft)}`;
    title =
      data.trialEndsAt === null
        ? 'Full-access trial'
        : `Your full-access trial ends ${formatDate(data.trialEndsAt)}.`;
  } else if (data.status === 'PAYMENT_PENDING') {
    label = 'Payment being verified';
    title = 'Nayaro is checking your subscription payment. Everything keeps working meanwhile.';
  } else if (data.status === 'PAST_DUE' || data.status === 'GRACE') {
    label = 'Payment due';
    tone = 'warn';
    title =
      data.graceEndsAt === null
        ? 'Your subscription payment is due.'
        : `Pay by ${formatDate(data.graceEndsAt)} to keep taking orders.`;
  }
  if (label === null) return null;

  const className = cn(
    'hidden h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-semibold md:flex',
    tone === 'trial'
      ? 'border-accent/25 bg-accent-soft text-accent-text'
      : 'border-warn/40 bg-warn/10 text-warn-fg',
  );
  const Icon = tone === 'trial' ? Clock : AlertTriangle;
  const content = (
    <>
      <Icon size={14} aria-hidden />
      {label}
    </>
  );
  return isOwner ? (
    <Link to="/subscription" title={title} className={cn(className, 'hover:border-accent/50')}>
      {content}
    </Link>
  ) : (
    <span title={title} className={className}>
      {content}
    </span>
  );
}

/**
 * Full-width notices under the header: the read-only state after a trial or
 * subscription ends, and the owner's trial reminders on days 1, 7, 11, 13 and
 * 14. Reminders are dismissible; the read-only notice is not.
 */
export function SubscriptionBanner(): JSX.Element | null {
  const { data } = useSubscriptionSummary();
  const isOwner = useAuthStore((state) => state.staff?.role === 'OWNER');
  const dismiss = useDismissTrialNotice();
  if (data === undefined) return null;

  if (data.access === 'READ_ONLY') {
    const ended = data.isTrial || data.planCode === null ? 'Your free trial has ended.' : 'Your subscription has ended.';
    return (
      <div
        role="status"
        className="border-border-3 bg-surface-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5 text-body sm:px-6"
      >
        <Lock size={16} aria-hidden className="text-accent shrink-0" />
        <p className="min-w-0 flex-1">
          <span className="font-semibold">{ended}</span>{' '}
          <span className="text-muted">
            Your data is safe and every record stays readable. Bills already open can still be paid and
            closed; new orders wait for a plan.
          </span>
        </p>
        {isOwner ? (
          <Link
            to="/subscription"
            className="bg-accent hover:bg-accent-strong inline-flex h-9 items-center rounded-control px-3.5 text-caption font-semibold text-white"
          >
            Choose a plan
          </Link>
        ) : (
          <span className="text-muted text-caption font-medium">Ask the owner to choose a plan.</span>
        )}
      </div>
    );
  }

  if (!isOwner || data.notice === null) return null;
  const notice = data.notice;
  return (
    <div
      role="status"
      className="border-accent/20 bg-accent-soft flex items-start gap-3 border-b px-4 py-2.5 text-body sm:items-center sm:px-6"
    >
      <Clock size={16} aria-hidden className="text-accent-text mt-0.5 shrink-0 sm:mt-0" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">{notice.title}.</span> <span className="text-text-2">{notice.body}</span>
      </p>
      <Link
        to="/subscription"
        className="text-accent-text hidden shrink-0 text-caption font-semibold underline-offset-4 hover:underline sm:inline"
      >
        See plans
      </Link>
      <button
        type="button"
        aria-label="Dismiss this reminder"
        disabled={dismiss.isPending}
        onClick={() => {
          dismiss.mutate(notice.dayMark);
        }}
        className="text-muted hover:bg-accent/10 hover:text-text grid size-8 shrink-0 place-items-center rounded-control"
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
