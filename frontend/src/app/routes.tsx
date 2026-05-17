import { createBrowserRouter, Navigate } from "react-router";
import { useAuth } from "@/app/context/AuthContext";
import type { Role } from "@/app/lib/constants";
import { ROLE_HOME } from "@/app/lib/constants";
import { AppShell } from "@/app/components/layout/AppShell";
import { Login } from "@/app/pages/Login";
import { AdminConsole } from "@/app/pages/admin/AdminConsole";
import { ProducerDashboard } from "@/app/pages/producer/ProducerDashboard";
import { ProducerProjectDetail } from "@/app/pages/producer/ProducerProjectDetail";
import { EPExpenseSheet } from "@/app/pages/ep/EPExpenseSheet";
import { CashierExpenseSheet } from "@/app/pages/cashier/CashierExpenseSheet";
import { AccountantQueue } from "@/app/pages/accountant/AccountantQueue";
import { AccountantEntryReview } from "@/app/pages/accountant/AccountantEntryReview";
import { AccountantExpenseSheet } from "@/app/pages/accountant/AccountantExpenseSheet";
import { AccountantProjectDashboard } from "@/app/pages/accountant/AccountantProjectDashboard";
import { AccountantProjectSheet } from "@/app/pages/accountant/AccountantProjectSheet";
import { DailySheetViewer } from "@/app/pages/shared/DailySheetViewer";
import { InventoryView } from "@/app/pages/shared/InventoryView";
import { EntryDetail } from "@/app/pages/shared/EntryDetail";
import { AssetsPage } from "@/app/pages/shared/AssetsPage";

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles: Role[];
}) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={ROLE_HOME[user.role]} replace />;
  }
  return <>{children}</>;
}

function RoleRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={ROLE_HOME[user.role]} replace />;
}

export const router = createBrowserRouter([
  {
    path: "/login",
    Component: Login,
  },
  {
    path: "/",
    element: <RoleRedirect />,
  },
  {
    path: "/admin",
    element: (
      <ProtectedRoute allowedRoles={["admin"]}>
        <AppShell>
          <AdminConsole />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/producer",
    element: (
      <ProtectedRoute allowedRoles={["producer"]}>
        <AppShell>
          <ProducerDashboard />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/producer/projects/:projectId",
    element: (
      <ProtectedRoute allowedRoles={["producer"]}>
        <AppShell>
          <ProducerProjectDetail />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/ep",
    element: (
      <ProtectedRoute allowedRoles={["executive_producer"]}>
        <AppShell>
          <EPExpenseSheet />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/cashier",
    element: (
      <ProtectedRoute allowedRoles={["cashier"]}>
        <AppShell>
          <CashierExpenseSheet />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/accountant",
    element: (
      <ProtectedRoute allowedRoles={["accountant"]}>
        <AppShell>
          <AccountantProjectDashboard />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/accountant/queue",
    element: (
      <ProtectedRoute allowedRoles={["accountant"]}>
        <AppShell>
          <AccountantQueue />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/accountant/projects/:projectId",
    element: (
      <ProtectedRoute allowedRoles={["accountant"]}>
        <AppShell>
          <AccountantProjectSheet />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/accountant/entries/:entryId",
    element: (
      <ProtectedRoute allowedRoles={["accountant"]}>
        <AppShell>
          <AccountantEntryReview />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/accountant/expenses",
    element: (
      <ProtectedRoute allowedRoles={["accountant"]}>
        <AppShell>
          <AccountantExpenseSheet />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/projects/:projectId/sheet/:sheetDate",
    element: (
      <ProtectedRoute allowedRoles={["cashier", "executive_producer", "accountant", "producer", "admin"]}>
        <AppShell>
          <DailySheetViewer />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/projects/:projectId/inventory",
    element: (
      <ProtectedRoute allowedRoles={["cashier", "executive_producer", "accountant", "producer", "admin"]}>
        <AppShell>
          <InventoryView />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/entries/:entryId",
    element: (
      <ProtectedRoute allowedRoles={["cashier", "executive_producer", "accountant", "producer", "admin"]}>
        <AppShell>
          <EntryDetail />
        </AppShell>
      </ProtectedRoute>
    ),
  },
  {
    path: "/assets",
    element: (
      <ProtectedRoute allowedRoles={["cashier", "executive_producer", "accountant", "producer", "admin"]}>
        <AppShell>
          <AssetsPage />
        </AppShell>
      </ProtectedRoute>
    ),
  },
]);
