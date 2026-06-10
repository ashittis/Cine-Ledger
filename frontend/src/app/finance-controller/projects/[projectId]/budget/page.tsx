import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetPage } from "@/app/pages/shared/MovieBudgetPage";

export default function FinanceControllerProjectBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <MovieBudgetPage />
    </ProtectedRoute>
  );
}
