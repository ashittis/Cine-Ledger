import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetPage } from "@/app/pages/shared/MovieBudgetPage";

export default function AccountsTeamProjectBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <MovieBudgetPage />
    </ProtectedRoute>
  );
}
