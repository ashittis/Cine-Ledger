import { ProtectedRoute } from "@/app/ProtectedRoute";
import { BudgetBreakdown } from "@/app/pages/shared/BudgetBreakdown";

export default function AccountsTeamBudgetBreakdownPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <BudgetBreakdown />
    </ProtectedRoute>
  );
}
