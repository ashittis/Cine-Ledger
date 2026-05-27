import { ProtectedRoute } from "@/app/ProtectedRoute";
import { CashierProjectPicker } from "@/app/pages/cashier/CashierProjectPicker";

export default function CashierPage() {
  return (
    <ProtectedRoute allowedRoles={["cashier"]}>
      <CashierProjectPicker />
    </ProtectedRoute>
  );
}
