import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerDailyView } from "@/app/pages/producer/ProducerDailyView";

export default function ProducerDailyPage() {
  return (
    <ProtectedRoute allowedRoles={["producer", "admin"]}>
      <ProducerDailyView />
    </ProtectedRoute>
  );
}
