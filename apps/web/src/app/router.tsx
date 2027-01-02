import { lazy, Suspense, type JSX, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import type { AuthenticatedStaff, FeatureKey, StaffRole } from '@nayaro/shared';
import { hasServicePermission } from '@nayaro/shared';
import { AppShell } from '@/components/layout/AppShell';
import { AuthenticatedRoute, FeatureRoute, PublicRoute, RoleRoute } from './routeGuards';
import { LoginScreen } from '@/screens/LoginScreen';

/** Screens load on first visit, so signing in does not download the whole back office. */
const DashboardScreen = lazy(() =>
  import('@/screens/DashboardScreen').then((module) => ({ default: module.DashboardScreen })),
);
const TablesScreen = lazy(() =>
  import('@/screens/TablesScreen').then((module) => ({ default: module.TablesScreen })),
);
const OrdersScreen = lazy(() =>
  import('@/screens/OrdersScreen').then((module) => ({ default: module.OrdersScreen })),
);
const OrderScreen = lazy(() =>
  import('@/screens/OrderScreen').then((module) => ({ default: module.OrderScreen })),
);
const KitchenScreen = lazy(() =>
  import('@/screens/KitchenScreen').then((module) => ({ default: module.KitchenScreen })),
);
const BillingScreen = lazy(() =>
  import('@/screens/BillingScreen').then((module) => ({ default: module.BillingScreen })),
);
const MenuScreen = lazy(() =>
  import('@/screens/MenuScreen').then((module) => ({ default: module.MenuScreen })),
);
const BillsScreen = lazy(() =>
  import('@/screens/BillsScreen').then((module) => ({ default: module.BillsScreen })),
);
const DrawerScreen = lazy(() =>
  import('@/screens/DrawerScreen').then((module) => ({ default: module.DrawerScreen })),
);
const ReportsScreen = lazy(() =>
  import('@/screens/ReportsScreen').then((module) => ({ default: module.ReportsScreen })),
);
const ComplianceScreen = lazy(() =>
  import('@/screens/ComplianceScreen').then((module) => ({ default: module.ComplianceScreen })),
);
const CustomersScreen = lazy(() =>
  import('@/screens/CustomersScreen').then((module) => ({ default: module.CustomersScreen })),
);
const StaffScreen = lazy(() =>
  import('@/screens/StaffScreen').then((module) => ({ default: module.StaffScreen })),
);
const GuestsScreen = lazy(() =>
  import('@/screens/GuestsScreen').then((module) => ({ default: module.GuestsScreen })),
);
const SettingsScreen = lazy(() =>
  import('@/screens/SettingsScreen').then((module) => ({ default: module.SettingsScreen })),
);
const ExpensesScreen = lazy(() =>
  import('@/screens/ExpensesScreen').then((module) => ({ default: module.ExpensesScreen })),
);
const InventoryScreen = lazy(() =>
  import('@/screens/InventoryScreen').then((module) => ({ default: module.InventoryScreen })),
);
const AvailabilityScreen = lazy(() =>
  import('@/screens/AvailabilityScreen').then((module) => ({ default: module.AvailabilityScreen })),
);
const PayrollScreen = lazy(() =>
  import('@/screens/PayrollScreen').then((module) => ({ default: module.PayrollScreen })),
);
const PlatformShell = lazy(() =>
  import('@/features/platform/PlatformShell').then((module) => ({ default: module.PlatformShell })),
);
const PlatformLoginScreen = lazy(() =>
  import('@/screens/platform/PlatformLoginScreen').then((module) => ({ default: module.PlatformLoginScreen })),
);
const PlatformOverviewScreen = lazy(() =>
  import('@/screens/platform/PlatformOverviewScreen').then((module) => ({ default: module.PlatformOverviewScreen })),
);
const PlatformTenantsScreen = lazy(() =>
  import('@/screens/platform/PlatformTenantsScreen').then((module) => ({ default: module.PlatformTenantsScreen })),
);
const PlatformTenantScreen = lazy(() =>
  import('@/screens/platform/PlatformTenantScreen').then((module) => ({ default: module.PlatformTenantScreen })),
);
const PlatformWebsiteScreen = lazy(() =>
  import('@/screens/platform/PlatformWebsiteScreen').then((module) => ({ default: module.PlatformWebsiteScreen })),
);
const PlatformSignupsScreen = lazy(() =>
  import('@/screens/platform/PlatformSignupsScreen').then((module) => ({ default: module.PlatformSignupsScreen })),
);
const PlatformSubscriptionsScreen = lazy(() =>
  import('@/screens/platform/PlatformSubscriptionsScreen').then((module) => ({ default: module.PlatformSubscriptionsScreen })),
);
const PlatformPlansScreen = lazy(() =>
  import('@/screens/platform/PlatformPlansScreen').then((module) => ({ default: module.PlatformPlansScreen })),
);
const PlatformActivityScreen = lazy(() =>
  import('@/screens/platform/PlatformActivityScreen').then((module) => ({ default: module.PlatformActivityScreen })),
);
const LandingScreen = lazy(() =>
  import('@/screens/LandingScreen').then((module) => ({ default: module.LandingScreen })),
);
const RegisterScreen = lazy(() =>
  import('@/screens/RegisterScreen').then((module) => ({ default: module.RegisterScreen })),
);
const GuestMenuScreen = lazy(() =>
  import('@/screens/GuestMenuScreen').then((module) => ({ default: module.GuestMenuScreen })),
);
const TableBillRoute = lazy(() =>
  import('@/features/billing/components/TableBillRoute').then((module) => ({
    default: module.TableBillRoute,
  })),
);

const SubscriptionScreen = lazy(() =>
  import('@/screens/SubscriptionScreen').then((module) => ({ default: module.SubscriptionScreen })),
);
const PricingScreen = lazy(() =>
  import('@/screens/PricingScreen').then((module) => ({ default: module.PricingScreen })),
);
const DemoScreen = lazy(() =>
  import('@/screens/DemoScreen').then((module) => ({ default: module.DemoScreen })),
);

const OnlineScreen = lazy(() =>
  import('@/screens/OnlineScreen').then((module) => ({ default: module.OnlineScreen })),
);
const PublicOrderScreen = lazy(() =>
  import('@/screens/PublicOrderScreen').then((module) => ({ default: module.PublicOrderScreen })),
);

const roles =
  (...allowed: readonly StaffRole[]) =>
  (staff: AuthenticatedStaff): boolean =>
    allowed.includes(staff.role);
const MANAGEMENT = roles('OWNER', 'MANAGER');
const BILLING = roles('OWNER', 'MANAGER', 'CASHIER');
const TAKES_ORDERS = (staff: AuthenticatedStaff): boolean =>
  hasServicePermission(staff, 'TAKE_ORDERS');

const anyone = (): boolean => true;

/** Role first, then plan: the screen renders only for a role that may use it, on a plan that includes it. */
function guard(
  allow: (staff: AuthenticatedStaff) => boolean,
  element: ReactNode,
  feature?: FeatureKey,
): JSX.Element {
  return (
    <RoleRoute allow={allow}>
      {feature === undefined ? element : <FeatureRoute feature={feature}>{element}</FeatureRoute>}
    </RoleRoute>
  );
}

/**
 * Browser history routing: the web server rewrites unknown paths to
 * index.html, so every screen has a real, shareable URL.
 */
export const router = createBrowserRouter([
  { path: '/m/:workspace', element: <GuestMenuScreen /> },
  {
    path: '/demo',
    element: (
      <Suspense fallback={null}>
        <DemoScreen />
      </Suspense>
    ),
  },
  // Pricing is public whether or not someone is signed in.
  {
    path: '/pricing',
    element: (
      <Suspense fallback={null}>
        <PricingScreen />
      </Suspense>
    ),
  },
  {
    path: '/order/:workspace',
    element: (
      <Suspense fallback={null}>
        <PublicOrderScreen />
      </Suspense>
    ),
  },
  // The Nayaro console: its own accounts and guard, outside the restaurant app.
  { path: '/admin/login', element: <PlatformLoginScreen /> },
  {
    path: '/admin',
    element: <PlatformShell />,
    children: [
      { index: true, element: <PlatformOverviewScreen /> },
      { path: 'website', element: <PlatformWebsiteScreen /> },
      { path: 'restaurants', element: <PlatformTenantsScreen /> },
      { path: 'restaurants/:id', element: <PlatformTenantScreen /> },
      { path: 'subscriptions', element: <PlatformSubscriptionsScreen /> },
      { path: 'plans', element: <PlatformPlansScreen /> },
      { path: 'signups', element: <PlatformSignupsScreen /> },
      { path: 'activity', element: <PlatformActivityScreen /> },
    ],
  },
  {
    element: <PublicRoute />,
    children: [
      // Visitors get the landing page; signed-in staff are sent to work by PublicRoute.
      { path: '/', element: <LandingScreen /> },
      { path: '/login', element: <LoginScreen /> },
      { path: '/register', element: <RegisterScreen /> },
    ],
  },
  {
    element: <AuthenticatedRoute />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/dashboard', element: guard(MANAGEMENT, <DashboardScreen />) },
          { path: '/tables', element: guard(TAKES_ORDERS, <TablesScreen />, 'floor.tables') },
          { path: '/kitchen', element: guard(anyone, <KitchenScreen />, 'kitchen.display') },
          { path: '/billing/table/:tableId', element: guard(BILLING, <TableBillRoute />) },
          { path: '/billing/:orderId', element: guard(BILLING, <BillingScreen />) },
          { path: '/customers', element: guard(BILLING, <CustomersScreen />, 'customers.crm') },
          { path: '/customers/:customerId', element: guard(BILLING, <CustomersScreen />, 'customers.crm') },
          { path: '/guests', element: guard(MANAGEMENT, <GuestsScreen />, 'guests.marketing') },
          { path: '/bills', element: guard(BILLING, <BillsScreen />, 'billing.invoices') },
          { path: '/drawer', element: guard(BILLING, <DrawerScreen />, 'cash.drawer') },
          { path: '/reports', element: guard(MANAGEMENT, <ReportsScreen />, 'reports.daily') },
          { path: '/compliance', element: guard(MANAGEMENT, <ComplianceScreen />, 'billing.invoices') },
          { path: '/online', element: guard(BILLING, <OnlineScreen />, 'online.ordering') },
          { path: '/expenses', element: guard(MANAGEMENT, <ExpensesScreen />, 'expenses') },
          { path: '/inventory', element: guard(MANAGEMENT, <InventoryScreen />, 'inventory') },
          { path: '/availability', element: <AvailabilityScreen /> },
          { path: '/menu', element: guard(MANAGEMENT, <MenuScreen />, 'menu.manage') },
          { path: '/staff', element: guard(MANAGEMENT, <StaffScreen />) },
          { path: '/payroll', element: guard(roles('OWNER'), <PayrollScreen />, 'payroll') },
          { path: '/orders', element: guard(TAKES_ORDERS, <OrdersScreen />) },
          {
            path: '/orders/table/:tableId',
            element: guard(TAKES_ORDERS, <OrderScreen mode="table" />),
          },
          {
            path: '/orders/takeaway',
            element: guard(TAKES_ORDERS, <OrderScreen mode="takeaway" />),
          },
          { path: '/orders/:orderId', element: guard(TAKES_ORDERS, <OrderScreen mode="order" />) },
          { path: '/settings', element: guard(MANAGEMENT, <SettingsScreen />) },
          { path: '/subscription', element: guard(roles('OWNER'), <SubscriptionScreen />) },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
