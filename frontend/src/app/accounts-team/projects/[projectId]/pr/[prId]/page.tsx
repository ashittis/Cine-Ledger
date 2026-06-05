"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRDetail } from "@/app/pages/shared/PRDetail";

export default function AccountsTeamProjectPRDetailPage() {
  const params = useParams<{ projectId: string; prId: string }>();
  const projectId = params?.projectId;
  const prId = params?.prId;
  if (!prId || !projectId) return null;
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <PRDetail
        prId={prId}
        backHref={`/accounts-team/inbox?project_id=${encodeURIComponent(projectId)}`}
        backLabel="Back to inbox"
      />
    </ProtectedRoute>
  );
}
