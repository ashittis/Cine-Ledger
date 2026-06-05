"use client";

import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRInbox } from "@/app/pages/shared/PRInbox";

export default function FinanceControllerHomePage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <PRInbox
        title="Finance Controller Inbox"
        description="PRs awaiting Finance Controller approval across all projects."
      />
    </ProtectedRoute>
  );
}
