import { ProtectedRoute } from "@/app/ProtectedRoute";
import { CashierExpenseSheet } from "@/app/pages/cashier/CashierExpenseSheet";

export default function CashierProjectExpensesPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <CashierExpenseSheet />
    </ProtectedRoute>
  );
}
