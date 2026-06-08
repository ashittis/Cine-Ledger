"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { ProtectedRoute } from "@/app/ProtectedRoute";

/** The project picker links to /finance-controller/projects/{id}; redirect to that
 * project's PR Inbox (the only surface chain reviewers use in a project). */
export default function ProjectHomeRedirect() {
  const params = useParams<{ projectId: string }>();
  const router = useRouter();
  const projectId = params?.projectId;
  useEffect(() => {
    if (projectId) router.replace(`/finance-controller/projects/${projectId}/inbox`);
  }, [projectId, router]);
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <div />
    </ProtectedRoute>
  );
}
