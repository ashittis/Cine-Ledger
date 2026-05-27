import { ProtectedRoute } from "@/app/ProtectedRoute";
import { EPExpenseSheet } from "@/app/pages/ep/EPExpenseSheet";

export default function EPPage() {
  return (
    <ProtectedRoute allowedRoles={["executive_producer"]}>
      <EPExpenseSheet />
    </ProtectedRoute>
  );
}
