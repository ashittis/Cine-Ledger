import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AssetsPage } from "@/app/pages/shared/AssetsPage";

export default function AccountantProjectAssetsPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <AssetsPage />
    </ProtectedRoute>
  );
}
