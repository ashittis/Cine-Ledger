import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetWorkbookPage } from "@/app/pages/shared/MovieBudgetWorkbookPage";

export default function AccountsTeamMovieBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <MovieBudgetWorkbookPage />
    </ProtectedRoute>
  );
}
