import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerDashboard } from "@/app/pages/producer/ProducerDashboard";

export default function ProducerDashboardPage() {
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <ProducerDashboard />
    </ProtectedRoute>
  );
}
