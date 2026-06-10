import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AssetsPage } from "@/app/pages/shared/AssetsPage";

export default function FinanceControllerProjectAssetsPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <AssetsPage />
    </ProtectedRoute>
  );
}
