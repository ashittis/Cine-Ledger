import { ProtectedRoute } from "@/app/ProtectedRoute";
import { BudgetBreakdown } from "@/app/pages/shared/BudgetBreakdown";

export default function ProducerMovieBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <BudgetBreakdown />
    </ProtectedRoute>
  );
}
