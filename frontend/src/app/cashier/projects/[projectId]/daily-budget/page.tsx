import { ProtectedRoute } from "@/app/ProtectedRoute";
import { DailyBudgetPage } from "@/app/pages/shared/DailyBudgetPage";

export default function CashierDailyBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <DailyBudgetPage />
    </ProtectedRoute>
  );
}
