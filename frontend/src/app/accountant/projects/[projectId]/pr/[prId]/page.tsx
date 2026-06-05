"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRDetail } from "@/app/pages/shared/PRDetail";

/** Project-scoped PR detail — opened from the in-project PR Inbox. Back link
 * preserves the `project_id` filter so the user returns to the same view. */
export default function AccountantProjectPRDetailPage() {
  const params = useParams<{ projectId: string; prId: string }>();
  const projectId = params?.projectId;
  const prId = params?.prId;
  if (!prId || !projectId) return null;
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <PRDetail
        prId={prId}
        backHref={`/accountant/inbox?project_id=${encodeURIComponent(projectId)}`}
        backLabel="Back to inbox"
      />
    </ProtectedRoute>
  );
}
