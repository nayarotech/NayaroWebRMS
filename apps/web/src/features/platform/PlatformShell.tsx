import { useEffect, useState, type JSX } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router';
import { Activity, BadgeCheck, BarChart3, LayoutDashboard, LogOut, MailQuestion, Store, Tags, type LucideIcon } from 'lucide-react';
import { RmsWordmark } from '@/components/brand/Brand';
import { EmptyState, LoadingState } from '@/components/ui/States';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { platformApi, usePlatformStore } from './platformApi';

const NAV: readonly { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/website', label: 'Website', icon: BarChart3 },
  { to: '/admin/restaurants', label: 'Restaurants', icon: Store },
  { to: '/admin/subscriptions', label: 'Subscriptions', icon: BadgeCheck },
  { to: '/admin/plans', label: 'Plans and prices', icon: Tags },
  { to: '/admin/signups', label: 'Unfinished sign-ups', icon: MailQuestion },
  { to: '/admin/activity', label: 'Activity', icon: Activity },
];

/**
 * The Nayaro console frame. Confirms the stored console token with the server
 * before showing anything, exactly like the restaurant app does with its own.
 */
export function PlatformShell(): JSX.Element {
  const { token, admin, setAdmin, clear } = usePlatformStore();
  const location = useLocation();
  const [unreachable, setUnreachable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Loading is derived from the data (a token but no admin yet), never kept in
  // a separate flag: a flag cleared in `finally` can be skipped when this
  // effect re-runs, leaving the console stuck on its loading screen.
  useEffect(() => {
    if (token === null || admin !== null) return;
    let cancelled = false;
    platformApi
      .me()
      .then((result) => {
        if (!cancelled) setAdmin(result.admin);
      })
      .catch(() => {
        // A rejected token is cleared by the client (back to sign-in); any
        // other failure leaves it in place for a retry.
        if (!cancelled) setUnreachable(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, admin, setAdmin, attempt]);

  if (token === null) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  if (admin === null) {
    return unreachable ? (
      <EmptyState
        className="h-dvh justify-center"
        title="Cannot reach the Nayaro console"
        description="Check your connection and try again."
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setUnreachable(false);
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </Button>
        }
      />
    ) : (
      <LoadingState label="Opening the Nayaro console…" className="h-dvh" />
    );
  }

  return (
    <div className="bg-base flex h-dvh overflow-hidden">
      <nav aria-label="Console" className="bg-sidebar text-rail-text border-rail-line hidden w-sidebar shrink-0 flex-col border-r lg:flex">
        <div className="flex h-topbar items-center justify-between gap-2 px-4">
          <RmsWordmark size="sm" />
          <span className="border-rail-line text-rail-text rounded-[4px] border px-1.5 py-0.5 text-[11px] font-semibold">
            Console
          </span>
        </div>
        <ul className="flex-1 space-y-px px-3 py-4">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end === true}
                className={({ isActive }) =>
                  cn(
                    'flex h-9 items-center gap-2.5 rounded-control px-2.5 text-body font-medium transition-colors',
                    isActive
                      ? 'bg-rail-active text-rail-active-text border-rail-line border font-semibold shadow-[0_1px_2px_rgb(28_26_23/6%)]'
                      : 'text-rail-text/85 hover:bg-rail-hover hover:text-rail-text border border-transparent',
                  )
                }
              >
                <Icon size={17} aria-hidden className="shrink-0" />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="border-rail-line border-t p-3">
          <div className="flex items-center gap-3 px-1">
            <span className="bg-navy grid size-9 shrink-0 place-items-center rounded-control text-white text-body font-semibold">
              {admin.name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate text-body font-semibold text-text">{admin.name}</p>
              <p className="text-rail-muted truncate text-caption">{admin.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void platformApi.logout().finally(clear);
            }}
            className="border-rail-line text-rail-text hover:bg-rail-hover mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-control border px-3 text-caption font-semibold hover:text-rail-text"
          >
            <LogOut size={15} aria-hidden />
            Sign out
          </button>
        </div>
      </nav>

      <main className="min-w-0 flex-1 overflow-y-auto">
        {/* Small screens: the same sections as a strip of links. */}
        <div className="bg-sidebar flex items-center gap-1 overflow-x-auto px-3 py-2 lg:hidden">
          {NAV.map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end === true}
              className={({ isActive }) =>
                cn(
                  'flex h-10 items-center rounded-control px-3 text-caption font-semibold whitespace-nowrap',
                  isActive ? 'bg-rail-active text-rail-active-text' : 'text-rail-text/85 hover:bg-rail-hover',
                )
              }
            >
              {label}
            </NavLink>
          ))}
        </div>
        <Outlet />
      </main>
    </div>
  );
}
