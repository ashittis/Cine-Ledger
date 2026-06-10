import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ShootSchedulePage } from "@/app/pages/shared/ShootSchedulePage";

export default function FinanceControllerShootSchedulePage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <ShootSchedulePage />
    </ProtectedRoute>
  );
}
