import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetPage } from "@/app/pages/shared/MovieBudgetPage";

export default function CashierProjectBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <MovieBudgetPage />
    </ProtectedRoute>
  );
}
