"use client";

import { useSearchParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRInbox } from "@/app/pages/shared/PRInbox";

export default function EPInboxPage() {
  const params = useSearchParams();
  const projectId = params.get("project_id") || undefined;
  return (
    <ProtectedRoute allowedRoles={["executive_producer"]}>
      <PRInbox projectId={projectId} />
    </ProtectedRoute>
  );
}
