"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRDetail } from "@/app/pages/shared/PRDetail";

export default function EPPRDetailPage() {
  const params = useParams<{ prId: string }>();
  const prId = params?.prId;
  if (!prId) return null;
  return (
    <ProtectedRoute allowedRoles={["executive_producer"]}>
      <PRDetail prId={prId} backHref="/ep/inbox" backLabel="Back to inbox" />
    </ProtectedRoute>
  );
}
