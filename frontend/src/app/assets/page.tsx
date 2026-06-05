import { ProtectedRoute } from "@/app/ProtectedRoute";
import { AssetsPage } from "@/app/pages/shared/AssetsPage";
import type { Role } from "@/app/lib/constants";

const ALL_ROLES: Role[] = ["accountant", "executive_producer", "accounts_team", "producer", "admin", "audit", "finance_controller", "ceo"];

export default function AssetsRoutePage() {
  return (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <AssetsPage />
    </ProtectedRoute>
  );
}
