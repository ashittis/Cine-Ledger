import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerProjectDetail } from "@/app/pages/producer/ProducerProjectDetail";

export default function ProducerProjectDetailPage() {
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <ProducerProjectDetail />
    </ProtectedRoute>
  );
}
