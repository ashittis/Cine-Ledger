import { ProtectedRoute } from "@/app/ProtectedRoute";
import { BudgetBreakdown } from "@/app/pages/shared/BudgetBreakdown";

export default function FinanceControllerBudgetBreakdownPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <BudgetBreakdown />
    </ProtectedRoute>
  );
}
