import { ProtectedRoute } from "@/app/ProtectedRoute";
import { CashLedger } from "@/app/pages/shared/CashLedger";

export default function AccountantProjectCashLedgerPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <CashLedger role="accountant" />
    </ProtectedRoute>
  );
}
