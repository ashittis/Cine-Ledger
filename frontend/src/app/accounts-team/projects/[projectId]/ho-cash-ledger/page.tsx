import { ProtectedRoute } from "@/app/ProtectedRoute";
import { HOCashLedger } from "@/app/pages/shared/HOCashLedger";

export default function AccountsTeamHOCashLedgerPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <HOCashLedger />
    </ProtectedRoute>
  );
}
