import type { JSX } from 'react';
import { NavLink } from 'react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { visibleNavigation } from '@/app/navigation';
import { RmsMark, RmsWordmark } from '@/components/brand/Brand';
import { useSubscriptionSummary } from '@/features/subscription/hooks/useSubscription';
import { cn } from '@/lib/utils';

export interface SidebarProps {
  readonly collapsed: boolean;
  readonly onToggle: () => void;
  /** Called after a link is followed, so the mobile drawer can close. */
  readonly onNavigate?: () => void;
  /** Hide the collapse control (the rail is compact by force on tablets). */
  readonly hideToggle?: boolean;
  readonly className?: string;
}

/**
 * The rail: a quiet warm-neutral column. The active item is lifted to white
 * with a hairline, so where you are reads at a glance from across the
 * counter. Items the plan leaves out are not shown at all.
 */
export function Sidebar({
  collapsed,
  onToggle,
  onNavigate,
  hideToggle = false,
  className,
}: SidebarProps): JSX.Element {
  const { staff, tenant } = useAuth();
  const { data: plan } = useSubscriptionSummary();
  const accessible = plan === undefined ? null : [...plan.features, ...plan.blockedFeatures.filter((entry) => entry.reason === 'READ_ONLY').map((entry) => entry.key)];
  const groups = staff === null ? [] : visibleNavigation(staff, accessible);

  return (
    <nav
      aria-label="Main"
      className={cn(
        'bg-sidebar text-rail-text border-rail-line flex h-full border-r shrink-0 flex-col transition-[width] duration-200',
        collapsed ? 'w-sidebar-collapsed' : 'w-sidebar',
        className,
      )}
    >
      <div
        className={cn(
          'flex h-topbar shrink-0 items-center',
          collapsed ? 'justify-center px-2' : 'px-4',
        )}
      >
        {collapsed ? (
          <RmsMark className="size-8" title="Nayaro RMS" />
        ) : (
          <RmsWordmark />
        )}
      </div>

      {tenant !== null &&
        (collapsed ? (
          <div
            title={`${tenant.name} (${tenant.workspace})`}
            className="border-rail-line mx-2.5 mb-1 grid h-9 place-items-center rounded-control border text-caption font-semibold"
          >
            {tenant.name.charAt(0).toUpperCase()}
          </div>
        ) : (
          <div className="border-rail-line mx-3 mb-1 rounded-control border px-3 py-2">
            <p className="truncate text-body font-semibold text-text">{tenant.name}</p>
            <p className="text-rail-muted truncate font-serial text-[10.5px]">{tenant.workspace}</p>
          </div>
        ))}

      <div className={cn('min-h-0 flex-1 overflow-y-auto py-3', collapsed ? 'px-2' : 'px-3')}>
        {groups.map((group) => (
          <div key={group.label ?? 'home'} className="mb-3 last:mb-0">
            {group.label !== null &&
              (collapsed ? (
                <div aria-hidden className="bg-rail-line mx-2 mb-2 h-px" />
              ) : (
                <p className="text-rail-muted mb-1 px-2.5 text-[11px] font-medium">{group.label}</p>
              ))}
            <ul className="space-y-px">
              {group.items.map(({ to, label, icon: Icon, description }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={to === '/orders/takeaway' || to === '/orders'}
                    onClick={onNavigate}
                    title={collapsed ? `${label}: ${description}` : undefined}
                    aria-label={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-control px-2.5 text-body font-medium transition-colors',
                        collapsed ? 'h-10 justify-center px-0' : 'h-9',
                        isActive
                          ? 'bg-rail-active text-rail-active-text border-rail-line border font-semibold shadow-[0_1px_2px_rgb(28_26_23/6%)]'
                          : 'text-rail-text/85 hover:bg-rail-hover hover:text-rail-text border border-transparent',
                      )
                    }
                  >
                    <Icon aria-hidden size={collapsed ? 19 : 17} strokeWidth={2} className="shrink-0" />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className={cn('border-rail-line shrink-0 border-t', collapsed ? 'flex justify-center p-2' : 'p-3')}>
        {!hideToggle && (
          <button
            type="button"
            onClick={onToggle}
            title={collapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="text-rail-muted hover:bg-rail-hover hover:text-rail-text flex h-8 items-center gap-2 rounded-control px-2 text-caption font-medium"
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            {!collapsed && 'Collapse'}
          </button>
        )}
      </div>
    </nav>
  );
}
