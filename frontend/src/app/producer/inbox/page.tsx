"use client";

import { useSearchParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRInbox } from "@/app/pages/shared/PRInbox";

export default function ProducerInboxPage() {
  const params = useSearchParams();
  const projectId = params.get("project_id") || undefined;
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <PRInbox
        projectId={projectId}
        title="PR Approvals"
        description="Final approvals required from the Producer."
      />
    </ProtectedRoute>
  );
}
