import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetPage } from "@/app/pages/shared/MovieBudgetPage";

export default function CeoProjectBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <MovieBudgetPage />
    </ProtectedRoute>
  );
}
