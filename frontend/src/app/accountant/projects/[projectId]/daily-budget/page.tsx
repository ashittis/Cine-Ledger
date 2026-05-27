import { ProtectedRoute } from "@/app/ProtectedRoute";
import { DailyBudgetPage } from "@/app/pages/shared/DailyBudgetPage";

export default function AccountantDailyBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <DailyBudgetPage />
    </ProtectedRoute>
  );
}
