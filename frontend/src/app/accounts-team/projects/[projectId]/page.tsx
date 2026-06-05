import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountsTeamProjectSheet } from "@/app/pages/accounts-team/AccountsTeamProjectSheet";

// Accountant project landing = Expense Sheet (entries awaiting review). The
// sidebar still exposes Budget Breakdown, Total Movie Budget, etc. — but the
// review queue is the primary entry point for this role.
export default function AccountsTeamProjectLandingPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <AccountsTeamProjectSheet />
    </ProtectedRoute>
  );
}
