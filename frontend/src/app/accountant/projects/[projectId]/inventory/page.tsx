import { ProtectedRoute } from "@/app/ProtectedRoute";
import { InventoryView } from "@/app/pages/shared/InventoryView";

export default function AccountantProjectInventoryPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <InventoryView />
    </ProtectedRoute>
  );
}
