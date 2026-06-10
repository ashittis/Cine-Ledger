import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetWorkbookPage } from "@/app/pages/shared/MovieBudgetWorkbookPage";

export default function FinanceControllerMovieBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <MovieBudgetWorkbookPage />
    </ProtectedRoute>
  );
}
