import { ProtectedRoute } from "@/app/ProtectedRoute";
import { MovieBudgetWorkbookPage } from "@/app/pages/shared/MovieBudgetWorkbookPage";

export default function CeoMovieBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <MovieBudgetWorkbookPage />
    </ProtectedRoute>
  );
}
