import { NAYARO_BRAND, nayaroCopyright } from '@nayaro/shared';
import { RmsMark, RmsWordmark } from '@/components/brand/Brand';

/**
 * The product's own identity. Nayaro RMS no longer wears the Nayaro
 * Technology corporate lockup; the company appears as attribution only.
 */
export function NayaroLogo({
  compact = false,
  tone = 'dark',
  className = '',
}: {
  compact?: boolean;
  /** `dark` = for dark/green grounds (paper ink); `light` = for paper grounds. */
  tone?: 'dark' | 'light';
  className?: string;
}) {
  return compact ? (
    <RmsMark className={className} title="Nayaro RMS" />
  ) : (
    <span role="img" aria-label="Nayaro RMS" className={className}>
      <RmsWordmark tone={tone === 'dark' ? 'paper' : 'ink'} />
    </span>
  );
}

export function NayaroAttribution({ className = '' }: { className?: string }) {
  return (
    <div className={className}>
      <p>{NAYARO_BRAND.productAttribution}</p>
      <p className="mt-1">{nayaroCopyright()}</p>
    </div>
  );
}
