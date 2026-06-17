import { use } from "react";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerProjectPRList } from "@/app/pages/producer/ProducerProjectPRList";

interface Props {
  params: Promise<{ projectId: string }>;
}

export default function ProducerProjectPRListPage({ params }: Props) {
  const { projectId } = use(params);
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <ProducerProjectPRList projectId={projectId} />
    </ProtectedRoute>
  );
}
