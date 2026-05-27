import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AssetsPage } from "@/app/pages/shared/AssetsPage";
import type { Role } from "@/app/lib/constants";

const ALL_ROLES: Role[] = ["cashier", "executive_producer", "accountant", "producer", "admin"];

export default function AssetsRoutePage() {
  return (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <AssetsPage />
    </ProtectedRoute>
  );
}
