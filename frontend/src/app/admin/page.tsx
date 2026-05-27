import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AdminConsole } from "@/app/pages/admin/AdminConsole";

export default function AdminPage() {
  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <AdminConsole />
    </ProtectedRoute>
  );
}
