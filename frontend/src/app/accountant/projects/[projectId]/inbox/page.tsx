"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRInbox } from "@/app/pages/shared/PRInbox";

export default function AccountantProjectInboxPage() {
  const params = useParams();
  const projectId = typeof params.projectId === "string" ? params.projectId : undefined;
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <PRInbox projectId={projectId} />
    </ProtectedRoute>
  );
}
