import { Suspense, useCallback, useState, type JSX } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useKeyboardShortcut } from '@/hooks/useKeyboardShortcut';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useRealtimeRecovery } from '@/hooks/useRealtimeRecovery';
import { readStorage, writeStorage } from '@/lib/storage';
import { LoadingState } from '@/components/ui/States';
import { Sidebar } from './Sidebar';
import { SupportViewBanner } from './SupportViewBanner';
import { Header } from './Header';
import { SubscriptionBanner } from '@/features/subscription/components/SubscriptionStatus';
import { useSubscriptionSync } from '@/features/subscription/hooks/useSubscription';
import { useNotificationCenter } from '@/features/notifications/useNotificationCenter';
import { NotificationToasts } from '@/features/notifications/NotificationBell';

const COLLAPSED_KEY = 'nayaro.sidebar.collapsed';

/**
 * The authenticated shell: light rail, header, plan notices, and one scrolling content area.
 *
 * Three widths: below 1024px the rail is a slide-over menu; on landscape
 * tablets and small laptops (1024-1279px) it is always the compact icon rail,
 * so the POS and floor keep their width; from 1280px it follows the user's
 * collapse preference.
 */
export function AppShell(): JSX.Element {
  const [collapsed, setCollapsed] = useState(() => readStorage(COLLAPSED_KEY) === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const compactByForce = useMediaQuery('(min-width: 1024px) and (max-width: 1279px)');
  // Working screens (an order, a bill, the kitchen) take the compact rail at
  // every width: the till needs the room more than the labels.
  const { pathname } = useLocation();
  const operational = /^\/(orders\/|billing\/|kitchen)/.test(pathname);
  useRealtimeRecovery();
  useSubscriptionSync();
  useNotificationCenter();

  const toggleSidebar = useCallback(() => {
    if (compactByForce) {
      setMobileOpen((value) => !value);
      return;
    }
    setCollapsed((value) => {
      writeStorage(COLLAPSED_KEY, String(!value));
      return !value;
    });
  }, [compactByForce]);
  useKeyboardShortcut('b', toggleSidebar, { ctrl: true });

  return (
    <div className="flex h-dvh overflow-hidden">
      <NotificationToasts />
      <Sidebar
        collapsed={collapsed || compactByForce || operational}
        onToggle={toggleSidebar}
        className="hidden lg:flex"
      />

      {mobileOpen && (
        <div className="fixed inset-0 z-40">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => {
              setMobileOpen(false);
            }}
            className="animate-fade absolute inset-0 bg-[var(--ny-overlay)]"
          />
          <Sidebar
            collapsed={false}
            hideToggle
            onToggle={toggleSidebar}
            onNavigate={() => {
              setMobileOpen(false);
            }}
            className="animate-rise shadow-overlay relative z-10"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <SupportViewBanner />
        <Header
          showMenuButton={compactByForce}
          onOpenMenu={() => {
            setMobileOpen(true);
          }}
        />
        <SubscriptionBanner />
        <main id="main" className="min-w-0 flex-1 overflow-y-auto">
          <Suspense fallback={<LoadingState />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
