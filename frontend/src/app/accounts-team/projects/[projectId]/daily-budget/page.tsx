import { ProtectedRoute } from "@/app/ProtectedRoute";
import { DailyBudgetPage } from "@/app/pages/shared/DailyBudgetPage";

export default function AccountsTeamDailyBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <DailyBudgetPage />
    </ProtectedRoute>
  );
}
