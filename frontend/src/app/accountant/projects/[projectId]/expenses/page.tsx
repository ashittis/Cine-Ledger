import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountantProjectSheet } from "@/app/pages/accountant/AccountantProjectSheet";

export default function AccountantProjectExpensesPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <AccountantProjectSheet />
    </ProtectedRoute>
  );
}
