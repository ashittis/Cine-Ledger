import { ProtectedRoute } from "@/app/ProtectedRoute";
import { BudgetBreakdown } from "@/app/pages/shared/BudgetBreakdown";

export default function AccountantBudgetBreakdownPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <BudgetBreakdown />
    </ProtectedRoute>
  );
}
