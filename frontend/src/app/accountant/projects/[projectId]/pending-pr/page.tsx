import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PendingPRPage } from "@/app/pages/shared/PendingPRPage";

export default function AccountantPendingPRPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <PendingPRPage />
    </ProtectedRoute>
  );
}
