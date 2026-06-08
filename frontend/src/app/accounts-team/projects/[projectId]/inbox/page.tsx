"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRInbox } from "@/app/pages/shared/PRInbox";

export default function AccountsTeamProjectInboxPage() {
  const params = useParams();
  const projectId = typeof params.projectId === "string" ? params.projectId : undefined;
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <PRInbox projectId={projectId} />
    </ProtectedRoute>
  );
}
