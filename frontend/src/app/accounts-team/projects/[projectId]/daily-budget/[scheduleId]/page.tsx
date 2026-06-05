import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ShootSchedulePage } from "@/app/pages/shared/ShootSchedulePage";

export default function AccountsTeamShootSchedulePage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <ShootSchedulePage />
    </ProtectedRoute>
  );
}
