import { ProtectedRoute } from "@/app/ProtectedRoute";
import { InventoryView } from "@/app/pages/shared/InventoryView";

export default function FinanceControllerProjectInventoryPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <InventoryView />
    </ProtectedRoute>
  );
}
