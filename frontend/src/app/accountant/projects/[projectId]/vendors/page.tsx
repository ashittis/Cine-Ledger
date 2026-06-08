import { ProtectedRoute } from "@/app/ProtectedRoute";
import { VendorRegistrationPage } from "@/app/pages/shared/VendorRegistrationPage";

export default function AccountantVendorsPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <VendorRegistrationPage />
    </ProtectedRoute>
  );
}
