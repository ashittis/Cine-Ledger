import { ProtectedRoute } from "@/app/ProtectedRoute";
import { InventoryView } from "@/app/pages/shared/InventoryView";
import type { Role } from "@/app/lib/constants";

const ALL_ROLES: Role[] = ["accountant", "executive_producer", "accounts_team", "producer", "admin", "audit", "finance_controller", "ceo"];

export default function InventoryPage() {
  return (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <InventoryView />
    </ProtectedRoute>
  );
}
