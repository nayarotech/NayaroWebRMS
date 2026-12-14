import { useEffect, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Menu, Play, X } from 'lucide-react';
import { NAYARO_BRAND, nayaroCopyright } from '@nayaro/shared';
import { RmsWordmark } from '@/components/brand/Brand';
import { cn } from '@/lib/utils';

/** The public site's measure: 12 columns inside 1240px, 20/32px gutters. */
export const siteContainer = 'mx-auto w-full max-w-[1240px] px-5 sm:px-8';

const NAV = [
  ['Product', '/#product'],
  ['How it works', '/#how'],
  ['Pricing', '/pricing'],
  ['Watch demo', '/demo'],
  ['Questions', '/#faq'],
] as const;

/** Primary call to action, the same everywhere on the public site. */
export function TrialButton({
  className,
  children = 'Start your free trial',
  size = 'md',
}: {
  readonly className?: string;
  readonly children?: ReactNode;
  readonly size?: 'md' | 'lg';
}): JSX.Element {
  return (
    <Link
      to="/register"
      className={cn(
        'bg-accent hover:bg-accent-strong focus-visible:ring-accent/40 inline-flex items-center justify-center rounded-control font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
        size === 'lg' ? 'h-12 px-6 text-[16px]' : 'h-10 px-4 text-[15px]',
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function WatchDemoButton({ size = 'md' }: { readonly size?: 'md' | 'lg' }): JSX.Element {
  return (
    <Link
      to="/demo"
      className={cn(
        'border-border-4 text-text hover:bg-neutral-tint focus-visible:ring-accent/40 inline-flex items-center justify-center gap-2 rounded-control border font-semibold outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
        size === 'lg' ? 'h-12 px-5 text-[16px]' : 'h-10 px-4 text-[15px]',
      )}
    >
      <Play size={17} aria-hidden />
      Watch demo
    </Link>
  );
}

export function SiteHeader(): JSX.Element {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <header className="border-border bg-base/95 sticky top-0 z-30 border-b">
      <div className={cn(siteContainer, 'flex h-16 items-center gap-6')}>
        <Link to="/" aria-label="Nayaro RMS home" className="shrink-0">
          <RmsWordmark />
        </Link>
        <nav aria-label="Site" className="hidden flex-1 items-center gap-1 lg:flex">
          {NAV.map(([label, to]) => (
            <Link
              key={to}
              to={to}
              className="text-text-2 hover:bg-neutral-tint rounded-control px-3 py-2 text-[15px] font-medium whitespace-nowrap"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link
            to="/login"
            className="text-text-2 hover:bg-neutral-tint hidden rounded-control px-3 py-2 text-[15px] font-medium whitespace-nowrap sm:block"
          >
            Sign in
          </Link>
          <TrialButton className="hidden sm:inline-flex" />
          <button
            type="button"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => {
              setOpen((value) => !value);
            }}
            className="hover:bg-neutral-tint grid size-10 place-items-center rounded-control lg:hidden"
          >
            {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
          </button>
        </div>
      </div>
      {open && (
        <nav aria-label="Site" className="border-border bg-base border-t lg:hidden">
          <ul className={cn(siteContainer, 'py-3')}>
            {NAV.map(([label, to]) => (
              <li key={to}>
                <Link
                  to={to}
                  onClick={() => {
                    setOpen(false);
                  }}
                  className="border-border block border-b py-3 text-[16px] font-medium"
                >
                  {label}
                </Link>
              </li>
            ))}
            <li>
              <Link to="/login" className="block py-3 text-[16px] font-medium">
                Sign in
              </Link>
            </li>
            <li className="pt-1 pb-2">
              <TrialButton className="w-full" size="lg" />
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}

/** `note` carries page-specific credits, such as photograph licences. */
export function SiteFooter({ note }: { readonly note?: ReactNode } = {}): JSX.Element {
  return (
    <footer className="border-border bg-surface-2 border-t">
      <div className={cn(siteContainer, 'grid gap-8 py-12 sm:grid-cols-12')}>
        <div className="sm:col-span-5">
          <RmsWordmark />
          <p className="text-muted mt-3 max-w-sm text-[14px] leading-relaxed">
            Restaurant management for Nepal: orders, kitchen, billing, stock and the day’s close, in one system.
          </p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-6 text-[14px] sm:col-span-7 sm:grid-cols-3">
          <div>
            <p className="font-semibold">Product</p>
            <ul className="text-muted mt-3 space-y-2">
              <li>
                <Link to="/#product" className="hover:text-text">
                  Stations
                </Link>
              </li>
              <li>
                <Link to="/pricing" className="hover:text-text">
                  Pricing
                </Link>
              </li>
              <li>
                <Link to="/demo" className="hover:text-text">
                  Watch demo
                </Link>
              </li>
              <li>
                <Link to="/register" className="hover:text-text">
                  Free trial
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="font-semibold">Restaurants</p>
            <ul className="text-muted mt-3 space-y-2">
              <li>
                <Link to="/login" className="hover:text-text">
                  Sign in
                </Link>
              </li>
              <li>
                <Link to="/#faq" className="hover:text-text">
                  Questions
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="font-semibold">Company</p>
            <ul className="text-muted mt-3 space-y-2">
              <li>
                <a href={NAYARO_BRAND.website} className="hover:text-text">
                  {NAYARO_BRAND.companyName}
                </a>
              </li>
            </ul>
          </div>
        </nav>
      </div>
      <div className="border-border border-t">
        <div className={cn(siteContainer, 'text-muted flex flex-wrap justify-between gap-2 py-5 text-[13px]')}>
          <span>{nayaroCopyright()}</span>
          <span>{NAYARO_BRAND.productAttribution}</span>
          {note !== undefined && <p className="text-muted-2 w-full text-[12.5px]">{note}</p>}
        </div>
      </div>
    </footer>
  );
}
