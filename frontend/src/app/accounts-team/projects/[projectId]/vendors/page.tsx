import { ProtectedRoute } from "@/app/ProtectedRoute";
import { VendorRegistrationPage } from "@/app/pages/shared/VendorRegistrationPage";

export default function AccountsTeamVendorsPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <VendorRegistrationPage />
    </ProtectedRoute>
  );
}
