import { ProtectedRoute } from "@/app/ProtectedRoute";
import { InventoryView } from "@/app/pages/shared/InventoryView";

export default function CeoProjectInventoryPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <InventoryView />
    </ProtectedRoute>
  );
}
