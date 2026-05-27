import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerDashboard } from "@/app/pages/producer/ProducerDashboard";

export default function ProducerPage() {
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <ProducerDashboard />
    </ProtectedRoute>
  );
}
