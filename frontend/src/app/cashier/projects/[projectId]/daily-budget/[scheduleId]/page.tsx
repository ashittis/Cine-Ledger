import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ShootSchedulePage } from "@/app/pages/shared/ShootSchedulePage";

export default function CashierShootSchedulePage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <ShootSchedulePage />
    </ProtectedRoute>
  );
}
