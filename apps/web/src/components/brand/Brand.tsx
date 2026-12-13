import type { JSX } from 'react';
import { cn } from '@/lib/utils';

/**
 * Nayaro RMS product identity, Modern Courtyard.
 *
 * The mark is a vermilion tile with an N drawn on the product grid: two
 * uprights and a diagonal, square-cut. It is the product's own mark; Nayaro
 * Technology appears only as attribution, and only on public pages.
 */
export function RmsMark({
  className,
  title,
  tone = 'accent',
}: {
  readonly className?: string;
  readonly title?: string;
  /** `accent` is the default tile; `ink` is the charcoal tile for print and one-colour use. */
  readonly tone?: 'accent' | 'ink';
}): JSX.Element {
  const field = tone === 'accent' ? '#C93A1B' : '#1C1A17';
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      role={title === undefined ? undefined : 'img'}
      aria-hidden={title === undefined ? true : undefined}
      aria-label={title}
    >
      <rect width="32" height="32" rx="5" fill={field} />
      <path d="M8 24V8h4.6l6.2 9.3V8H24v16h-4.6l-6.2-9.3V24z" fill="#FBFAF7" />
    </svg>
  );
}

/** Mark plus the product name, set in Archivo: Nayaro in weight, RMS quieter. */
export function RmsWordmark({
  className,
  tone = 'ink',
  size = 'md',
}: {
  readonly className?: string;
  /** `ink` on warm white, `paper` on charcoal or photography. */
  readonly tone?: 'ink' | 'paper';
  readonly size?: 'sm' | 'md' | 'lg';
}): JSX.Element {
  const scale = { sm: 'text-[15px]', md: 'text-[17px]', lg: 'text-[21px]' }[size];
  const markSize = { sm: 'size-6', md: 'size-7', lg: 'size-8' }[size];
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <RmsMark className={cn(markSize, 'shrink-0')} />
      <span
        className={cn(
          'leading-none font-bold tracking-[-0.02em] whitespace-nowrap',
          scale,
          tone === 'ink' ? 'text-text' : 'text-white',
        )}
      >
        Nayaro
        <span className={cn('ml-[0.3em] font-medium', tone === 'ink' ? 'text-muted' : 'text-white/70')}>RMS</span>
      </span>
    </span>
  );
}
