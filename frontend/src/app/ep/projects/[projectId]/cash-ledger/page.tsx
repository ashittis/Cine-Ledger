import { ProtectedRoute } from "@/app/ProtectedRoute";
import { CashLedger } from "@/app/pages/shared/CashLedger";

export default function EPProjectCashLedgerPage() {
  return (
    <ProtectedRoute allowedRoles={["executive_producer"]}>
      <CashLedger role="executive_producer" readOnly />
    </ProtectedRoute>
  );
}
