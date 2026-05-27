import { ProtectedRoute } from "@/app/ProtectedRoute";
import { BudgetBreakdown } from "@/app/pages/shared/BudgetBreakdown";

export default function CashierProjectLandingPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <BudgetBreakdown />
    </ProtectedRoute>
  );
}
