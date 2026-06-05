import { ProtectedRoute } from "@/app/ProtectedRoute";
import { InventoryView } from "@/app/pages/shared/InventoryView";

export default function AccountsTeamProjectInventoryPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <InventoryView />
    </ProtectedRoute>
  );
}
