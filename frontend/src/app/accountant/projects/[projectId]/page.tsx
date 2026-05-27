import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountantProjectSheet } from "@/app/pages/accountant/AccountantProjectSheet";

// Accountant project landing = Expense Sheet (entries awaiting review). The
// sidebar still exposes Budget Breakdown, Total Movie Budget, etc. — but the
// review queue is the primary entry point for this role.
export default function AccountantProjectLandingPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <AccountantProjectSheet />
    </ProtectedRoute>
  );
}
