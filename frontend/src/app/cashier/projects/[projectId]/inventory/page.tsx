import { ProtectedRoute } from "@/app/ProtectedRoute";
import { InventoryView } from "@/app/pages/shared/InventoryView";

export default function CashierProjectInventoryPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <InventoryView />
    </ProtectedRoute>
  );
}
