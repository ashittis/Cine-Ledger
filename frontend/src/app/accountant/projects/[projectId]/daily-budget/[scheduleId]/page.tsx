import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ShootSchedulePage } from "@/app/pages/shared/ShootSchedulePage";

export default function AccountantShootSchedulePage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <ShootSchedulePage />
    </ProtectedRoute>
  );
}
