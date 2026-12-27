import { useEffect, useRef, useState, type JSX } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ChevronDown, LogOut, Menu, Moon, Sun } from 'lucide-react';
import { ConnectionBadge } from '@/components/ui/ConnectionBadge';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/hooks/useTheme';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { LowStockAlert } from '@/features/operations/LowStockAlert';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { SubscriptionIndicator } from '@/features/subscription/components/SubscriptionStatus';
import { currentSection } from '@/app/navigation';

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

const ROLE_LABELS = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  CASHIER: 'Cashier',
  WAITER: 'Waiter',
  KITCHEN: 'Kitchen',
} as const;

export function Header({
  onOpenMenu,
  showMenuButton = false,
}: {
  readonly onOpenMenu: () => void;
  /** Also offer the menu button on wide screens (compact rail on tablets). */
  readonly showMenuButton?: boolean;
}): JSX.Element {
  const { pathname } = useLocation();
  const section = currentSection(pathname);
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="border-border sticky top-0 z-20 flex h-topbar shrink-0 items-center gap-2 border-b bg-(--ny-header-bg) px-3 backdrop-blur-sm sm:px-5 lg:px-6">
      <Button
        variant="ghost"
        iconOnly
        icon={Menu}
        aria-label="Open menu"
        onClick={onOpenMenu}
        className={showMenuButton ? undefined : 'lg:hidden'}
      />
      {section !== null && (
        <div className="flex min-w-0 items-center gap-2">
          <section.icon size={17} aria-hidden className="text-muted-3 hidden shrink-0 sm:block" />
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{section.label}</span>
        </div>
      )}

      <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
        <SubscriptionIndicator />
        <LowStockAlert />
        <ConnectionBadge />
        <NotificationBell />
        <Button
          variant="ghost"
          iconOnly
          icon={theme === 'dark' ? Sun : Moon}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          onClick={toggleTheme}
        />
        <UserMenu />
      </div>
    </header>
  );
}

function UserMenu(): JSX.Element | null {
  const { staff, tenant, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent): void => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  if (staff === null) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
        }}
        className="hover:bg-neutral-tint flex h-10 items-center gap-2 rounded-control pr-1.5 pl-1"
      >
        <span className="bg-navy grid size-8 place-items-center rounded-control text-caption font-semibold text-white">
          {initialsOf(staff.name)}
        </span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-caption font-semibold">{staff.name}</span>
          <span className="text-muted block text-[11px] font-medium">{ROLE_LABELS[staff.role]}</span>
        </span>
        <ChevronDown size={15} className="text-muted hidden sm:block" aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          className="border-border bg-surface shadow-overlay animate-rise absolute right-0 mt-2 w-64 rounded-card border p-1.5"
        >
          <div className="px-3 py-2.5">
            <p className="text-body font-semibold">{staff.name}</p>
            <p className="text-muted text-caption">
              {staff.username} · {ROLE_LABELS[staff.role]}
            </p>
            {tenant !== null && <p className="text-muted mt-1 truncate text-caption">{tenant.name}</p>}
          </div>
          <div className="border-border my-1 border-t" />
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void signOut().then(() => navigate('/login', { replace: true }));
            }}
            className="text-danger hover:bg-danger/8 flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-body font-medium"
          >
            <LogOut size={16} aria-hidden />
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}
