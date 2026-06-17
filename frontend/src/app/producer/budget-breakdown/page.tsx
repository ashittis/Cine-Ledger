import { ProtectedRoute } from "@/app/ProtectedRoute";
import { ProducerBudgetBreakdownHome } from "@/app/pages/producer/ProducerBudgetBreakdownHome";

export default function ProducerBudgetBreakdownPage() {
  return (
    <ProtectedRoute allowedRoles={["producer"]}>
      <ProducerBudgetBreakdownHome />
    </ProtectedRoute>
  );
}
