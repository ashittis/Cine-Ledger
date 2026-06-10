import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AssetsPage } from "@/app/pages/shared/AssetsPage";

export default function CeoProjectAssetsPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <AssetsPage />
    </ProtectedRoute>
  );
}
