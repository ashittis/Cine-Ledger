import { ProtectedRoute } from "@/app/ProtectedRoute";
import { CashLedger } from "@/app/pages/shared/CashLedger";

export default function AccountsTeamProjectCashLedgerPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <CashLedger role="accounts_team" />
    </ProtectedRoute>
  );
}
