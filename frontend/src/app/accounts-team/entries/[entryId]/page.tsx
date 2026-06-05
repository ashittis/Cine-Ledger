import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountsTeamEntryReview } from "@/app/pages/accounts-team/AccountsTeamEntryReview";

export default function AccountsTeamEntryReviewPage() {
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <AccountsTeamEntryReview />
    </ProtectedRoute>
  );
}
