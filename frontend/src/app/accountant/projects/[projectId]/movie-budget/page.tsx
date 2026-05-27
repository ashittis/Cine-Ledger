import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetWorkbookPage } from "@/app/pages/shared/MovieBudgetWorkbookPage";

export default function AccountantMovieBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <MovieBudgetWorkbookPage />
    </ProtectedRoute>
  );
}
