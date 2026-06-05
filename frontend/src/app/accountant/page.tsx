import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountantProjectPicker } from "@/app/pages/accountant/AccountantProjectPicker";

export default function AccountantPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <AccountantProjectPicker />
    </ProtectedRoute>
  );
}
