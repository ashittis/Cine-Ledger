"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRDetail } from "@/app/pages/shared/PRDetail";

export default function AccountantPRDetailPage() {
  const params = useParams<{ prId: string }>();
  const prId = params?.prId;
  if (!prId) return null;
  return (
    <ProtectedRoute allowedRoles={["accountant"]}>
      <PRDetail prId={prId} backHref="/accountant/inbox" backLabel="Back to inbox" />
    </ProtectedRoute>
  );
}
