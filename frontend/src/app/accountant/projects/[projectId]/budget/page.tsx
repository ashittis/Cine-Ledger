import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetPage } from "@/app/pages/shared/MovieBudgetPage";

export default function AccountantProjectBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <MovieBudgetPage />
    </ProtectedRoute>
  );
}
