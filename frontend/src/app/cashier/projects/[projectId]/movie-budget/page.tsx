import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetWorkbookPage } from "@/app/pages/shared/MovieBudgetWorkbookPage";

export default function CashierMovieBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <MovieBudgetWorkbookPage />
    </ProtectedRoute>
  );
}
