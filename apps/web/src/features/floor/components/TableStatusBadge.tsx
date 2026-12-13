import type { JSX } from 'react';
import type { TableStatus } from '@nayaro/shared';
import { cn } from '@/lib/utils';
import { TABLE_STATUS_PRESENTATION } from '../tableStatus';

export interface TableStatusBadgeProps {
  readonly status: TableStatus;
  readonly className?: string;
}

/**
 * Colour is never the only signal. Every badge carries a shape (its mark) and
 * its label in words, so the board is readable by someone who cannot
 * distinguish amber from green.
 */
export function TableStatusBadge({ status, className }: TableStatusBadgeProps): JSX.Element {
  const presentation = TABLE_STATUS_PRESENTATION[status];
  const Icon = presentation.icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-[12px] font-semibold',
        presentation.text,
        className,
      )}
    >
      <Icon aria-hidden size={13} strokeWidth={2.4} className="shrink-0" />
      {presentation.label}
    </span>
  );
}
