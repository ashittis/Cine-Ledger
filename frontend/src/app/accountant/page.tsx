import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountantProjectDashboard } from "@/app/pages/accountant/AccountantProjectDashboard";

export default function AccountantPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <AccountantProjectDashboard />
    </ProtectedRoute>
  );
}
