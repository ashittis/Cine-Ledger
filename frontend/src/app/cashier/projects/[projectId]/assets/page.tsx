import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AssetsPage } from "@/app/pages/shared/AssetsPage";

export default function CashierProjectAssetsPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <AssetsPage />
    </ProtectedRoute>
  );
}
