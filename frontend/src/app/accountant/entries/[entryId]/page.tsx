import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AccountantEntryReview } from "@/app/pages/accountant/AccountantEntryReview";

export default function AccountantEntryReviewPage() {
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <AccountantEntryReview />
    </ProtectedRoute>
  );
}
