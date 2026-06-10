import { ProtectedRoute } from "@/app/ProtectedRoute";
import { VendorRegistrationPage } from "@/app/pages/shared/VendorRegistrationPage";

export default function FinanceControllerVendorsPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <VendorRegistrationPage />
    </ProtectedRoute>
  );
}
