import { ProtectedRoute } from "@/app/ProtectedRoute";
import { DailyBudgetPage } from "@/app/pages/shared/DailyBudgetPage";

export default function CeoDailyBudgetPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <DailyBudgetPage />
    </ProtectedRoute>
  );
}
