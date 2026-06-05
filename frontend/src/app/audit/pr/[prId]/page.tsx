"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRDetail } from "@/app/pages/shared/PRDetail";

export default function AuditPRDetailPage() {
  const params = useParams<{ prId: string }>();
  const prId = params?.prId;
  if (!prId) return null;
  return (
    <ProtectedRoute allowedRoles={["audit"]}>
      <PRDetail prId={prId} backHref="/audit" backLabel="Back to inbox" />
    </ProtectedRoute>
  );
}
