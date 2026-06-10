import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PendingPRPage } from "@/app/pages/shared/PendingPRPage";

export default function FinanceControllerPendingPRPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <PendingPRPage />
    </ProtectedRoute>
  );
}
