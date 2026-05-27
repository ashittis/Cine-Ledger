import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PendingPRPage } from "@/app/pages/shared/PendingPRPage";

export default function CashierPendingPRPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <PendingPRPage />
    </ProtectedRoute>
  );
}
