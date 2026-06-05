"use client";

import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRInbox } from "@/app/pages/shared/PRInbox";

export default function AuditHomePage() {
  return (
    <ProtectedRoute allowedRoles={["audit"]}>
      <PRInbox
        title="Audit Inbox"
        description="PRs awaiting Audit verification across all projects."
      />
    </ProtectedRoute>
  );
}
