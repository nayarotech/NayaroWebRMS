import type { JSX, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Document numbers and committed states.
 *
 *   <Serial>  a document number: KOT, order, invoice. Tabular, quiet.
 *   <Stamp>   a committed state: PAID, VOID, SENT, REFUNDED. A square-cut
 *             label whose text, not colour, carries the meaning.
 */

export function Serial({
  children,
  prefix,
  className,
  tone = 'serial',
}: {
  readonly children: ReactNode;
  /** e.g. "KOT", "Order", "Bill". Rendered quieter than the number. */
  readonly prefix?: string;
  readonly className?: string;
  /** `serial` reads at body contrast; `muted` for long lists where many serials repeat. */
  readonly tone?: 'serial' | 'muted';
}): JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-baseline gap-1 font-serial text-[12px] font-semibold whitespace-nowrap',
        tone === 'serial' ? 'text-text-2' : 'text-muted-2',
        className,
      )}
    >
      {prefix !== undefined && <span className="text-muted font-medium">{prefix}</span>}
      <span>{children}</span>
    </span>
  );
}

export type StampTone = 'paid' | 'void' | 'sent' | 'ready' | 'neutral' | 'warning';

const STAMP_TONES: Record<StampTone, string> = {
  paid: 'bg-ok/10 text-ok-fg border-ok/40',
  ready: 'bg-ok/10 text-ok-fg border-ok/40',
  sent: 'bg-status-occupied/10 text-status-occupied border-status-occupied/40',
  void: 'bg-danger/8 text-danger-fg border-danger/40',
  warning: 'bg-warn/10 text-warn-fg border-warn/40',
  neutral: 'bg-surface-2 text-muted border-border-3',
};

export function Stamp({
  children,
  tone = 'neutral',
  size = 'md',
  animate = false,
  className,
}: {
  readonly children: ReactNode;
  readonly tone?: StampTone;
  readonly size?: 'sm' | 'md' | 'lg';
  /** Kept for callers from the previous identity; states no longer tilt. */
  readonly tilt?: boolean;
  /** Settle the label in when the state has just been committed. */
  readonly animate?: boolean;
  readonly className?: string;
}): JSX.Element {
  const sizes = {
    sm: 'h-5 px-1.5 text-[11px]',
    md: 'h-6 px-2 text-[12px]',
    lg: 'h-8 px-3 text-[14px]',
  }[size];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-control border font-semibold tracking-[0.02em] whitespace-nowrap uppercase',
        sizes,
        STAMP_TONES[tone],
        animate && 'animate-stamp',
        className,
      )}
    >
      {children}
    </span>
  );
}
