import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountantExpenseSheet } from "@/app/pages/accountant/AccountantExpenseSheet";

export default function AccountantProjectExpensesPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <AccountantExpenseSheet />
    </ProtectedRoute>
  );
}
