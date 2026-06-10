import { ProtectedRoute } from "@/app/ProtectedRoute";
import { CashLedger } from "@/app/pages/shared/CashLedger";

export default function CeoProjectCashLedgerPage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <CashLedger role="ceo" readOnly />
    </ProtectedRoute>
  );
}
