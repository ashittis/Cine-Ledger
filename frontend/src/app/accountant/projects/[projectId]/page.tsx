import { ProtectedRoute } from "@/app/ProtectedRoute";
import { BudgetBreakdown } from "@/app/pages/shared/BudgetBreakdown";

export default function AccountantProjectLandingPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <BudgetBreakdown />
    </ProtectedRoute>
  );
}
