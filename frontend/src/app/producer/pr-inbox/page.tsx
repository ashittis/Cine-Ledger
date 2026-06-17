import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerPRInboxHome } from "@/app/pages/producer/ProducerPRInboxHome";

export default function ProducerPRInboxPage() {
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <ProducerPRInboxHome />
    </ProtectedRoute>
  );
}
