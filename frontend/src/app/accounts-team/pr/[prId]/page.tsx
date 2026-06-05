"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRDetail } from "@/app/pages/shared/PRDetail";

export default function AccountsTeamPRDetailPage() {
  const params = useParams<{ prId: string }>();
  const prId = params?.prId;
  if (!prId) return null;
  return (
    <ProtectedRoute allowedRoles={["accounts_team"]}>
      <PRDetail prId={prId} backHref="/accounts-team/inbox" backLabel="Back to inbox" />
    </ProtectedRoute>
  );
}
