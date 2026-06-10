import { ProtectedRoute } from "@/app/ProtectedRoute";
import { VendorRegistrationPage } from "@/app/pages/shared/VendorRegistrationPage";

export default function CeoVendorsPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <VendorRegistrationPage />
    </ProtectedRoute>
  );
}
