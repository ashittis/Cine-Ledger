import { ProtectedRoute } from "@/app/ProtectedRoute";
import { CashLedger } from "@/app/pages/shared/CashLedger";

export default function FinanceControllerProjectCashLedgerPage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <CashLedger role="finance_controller" readOnly />
    </ProtectedRoute>
  );
}
