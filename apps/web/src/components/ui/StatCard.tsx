import type { JSX, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface StatCardProps {
  readonly label: string;
  readonly value: ReactNode;
  readonly icon?: LucideIcon;
  /** Secondary line: a comparison, a count, or context. */
  readonly detail?: ReactNode;
  readonly tone?: 'default' | 'accent' | 'warning' | 'danger';
  readonly onClick?: () => void;
}

const ICON_TONES = {
  default: 'text-muted-3',
  accent: 'text-accent-text',
  warning: 'text-warn',
  danger: 'text-danger',
} as const;

export function StatCard({
  label,
  value,
  icon: Icon,
  detail,
  tone = 'default',
  onClick,
}: StatCardProps): JSX.Element {
  const body = (
    <>
      <div className="flex items-center gap-1.5">
        {Icon !== undefined && (
          <Icon aria-hidden size={14} strokeWidth={2.2} className={cn('shrink-0', ICON_TONES[tone])} />
        )}
        <p className="text-muted text-caption font-medium">{label}</p>
      </div>
      <p className="mt-1.5 text-[1.5rem] leading-8 font-semibold tracking-[-0.02em]">
        {value}
      </p>
      {detail !== undefined && <div className="text-muted mt-1 text-caption">{detail}</div>}
    </>
  );
  const shell = 'border-border bg-surface rounded-card border px-4 py-3.5 text-left';
  return onClick === undefined ? (
    <div className={shell}>{body}</div>
  ) : (
    <button
      type="button"
      onClick={onClick}
      className={cn(shell, 'hover:border-border-4 transition-colors')}
    >
      {body}
    </button>
  );
}
