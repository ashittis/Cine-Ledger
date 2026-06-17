import { use } from "react";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerProjectBudgetLanding } from "@/app/pages/producer/ProducerProjectBudgetLanding";

interface Props {
  params: Promise<{ projectId: string }>;
}

export default function ProducerBudgetBreakdownProjectPage({ params }: Props) {
  const { projectId } = use(params);
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <ProducerProjectBudgetLanding projectId={projectId} />
    </ProtectedRoute>
  );
}
