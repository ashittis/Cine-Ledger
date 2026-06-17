import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerProjectPRList } from "@/app/pages/producer/ProducerProjectPRList";

interface Props {
  params: { projectId: string };
}

export default function ProducerProjectPRListPage({ params }: Props) {
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <ProducerProjectPRList projectId={params.projectId} />
    </ProtectedRoute>
  );
}
