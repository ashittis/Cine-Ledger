import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountsTeamProjectSheet } from "@/app/pages/accounts-team/AccountsTeamProjectSheet";

export default function AccountsTeamProjectExpensesPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <AccountsTeamProjectSheet />
    </ProtectedRoute>
  );
}
