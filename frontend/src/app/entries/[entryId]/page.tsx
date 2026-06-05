import { ProtectedRoute } from "@/app/ProtectedRoute";
import { EntryDetail } from "@/app/pages/shared/EntryDetail";
import type { Role } from "@/app/lib/constants";

const ALL_ROLES: Role[] = ["accountant", "executive_producer", "accounts_team", "producer", "admin", "audit", "finance_controller", "ceo"];

export default function EntryDetailPage() {
  return (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <EntryDetail />
    </ProtectedRoute>
  );
}
