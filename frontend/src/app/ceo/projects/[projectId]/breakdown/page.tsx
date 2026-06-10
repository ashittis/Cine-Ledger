import { ProtectedRoute } from "@/app/ProtectedRoute";
import { BudgetBreakdown } from "@/app/pages/shared/BudgetBreakdown";

export default function CeoBudgetBreakdownPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <BudgetBreakdown />
    </ProtectedRoute>
  );
}
