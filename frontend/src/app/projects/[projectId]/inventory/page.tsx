import { ProtectedRoute } from "@/app/ProtectedRoute";
import { InventoryView } from "@/app/pages/shared/InventoryView";
import type { Role } from "@/app/lib/constants";

const ALL_ROLES: Role[] = ["cashier", "executive_producer", "accountant", "producer", "admin"];

export default function InventoryPage() {
  return (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <InventoryView />
    </ProtectedRoute>
  );
}
