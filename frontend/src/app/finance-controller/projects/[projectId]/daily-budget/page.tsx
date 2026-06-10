import { ProtectedRoute } from "@/app/ProtectedRoute";
import { DailyBudgetPage } from "@/app/pages/shared/DailyBudgetPage";

export default function FinanceControllerDailyBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <DailyBudgetPage />
    </ProtectedRoute>
  );
}
