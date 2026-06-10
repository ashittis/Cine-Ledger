import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PendingPRPage } from "@/app/pages/shared/PendingPRPage";

export default function CeoPendingPRPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <PendingPRPage />
    </ProtectedRoute>
  );
}
