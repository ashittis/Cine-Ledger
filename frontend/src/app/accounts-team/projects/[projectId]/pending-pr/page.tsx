import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PendingPRPage } from "@/app/pages/shared/PendingPRPage";

export default function AccountsTeamPendingPRPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <PendingPRPage />
    </ProtectedRoute>
  );
}
