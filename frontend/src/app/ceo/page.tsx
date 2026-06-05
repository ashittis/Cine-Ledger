"use client";

import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRInbox } from "@/app/pages/shared/PRInbox";

export default function CeoHomePage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <PRInbox
        title="CEO Inbox"
        description="PRs awaiting CEO sign-off across all projects."
      />
    </ProtectedRoute>
  );
}
