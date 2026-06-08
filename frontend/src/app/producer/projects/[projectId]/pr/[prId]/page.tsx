"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRDetail } from "@/app/pages/shared/PRDetail";

export default function ProjectPRDetailPage() {
  const params = useParams<{ projectId: string; prId: string }>();
  const projectId = params?.projectId;
  const prId = params?.prId;
  if (!prId || !projectId) return null;
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <PRDetail
        prId={prId}
        backHref={`/producer/projects/${projectId}/inbox`}
        backLabel="Back to inbox"
      />
    </ProtectedRoute>
  );
}
