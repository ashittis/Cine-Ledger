"use client";

import { useParams } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PRDetail } from "@/app/pages/shared/PRDetail";

export default function FinanceControllerPRDetailPage() {
  const params = useParams<{ prId: string }>();
  const prId = params?.prId;
  if (!prId) return null;
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <PRDetail prId={prId} backHref="/finance-controller" backLabel="Back to inbox" />
    </ProtectedRoute>
  );
}
