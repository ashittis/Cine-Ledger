"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRInbox } from "@/app/pages/shared/PRInbox";

export default function ProjectInboxPage() {
  const params = useParams();
  const projectId = typeof params.projectId === "string" ? params.projectId : undefined;
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <PRInbox projectId={projectId} />
    </ProtectedRoute>
  );
}
