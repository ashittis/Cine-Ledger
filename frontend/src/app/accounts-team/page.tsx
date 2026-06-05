import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountsTeamProjectDashboard } from "@/app/pages/accounts-team/AccountsTeamProjectDashboard";

export default function AccountsTeamPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <AccountsTeamProjectDashboard />
    </ProtectedRoute>
  );
}
