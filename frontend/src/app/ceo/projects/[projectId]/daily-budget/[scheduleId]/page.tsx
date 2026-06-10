import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ShootSchedulePage } from "@/app/pages/shared/ShootSchedulePage";

export default function CeoShootSchedulePage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <ShootSchedulePage />
    </ProtectedRoute>
  );
}
