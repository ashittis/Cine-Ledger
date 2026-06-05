import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AssetsPage } from "@/app/pages/shared/AssetsPage";

export default function AccountsTeamProjectAssetsPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <AssetsPage />
    </ProtectedRoute>
  );
}
