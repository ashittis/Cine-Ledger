import { ProtectedRoute } from "@/app/ProtectedRoute";
import { EntryDetail } from "@/app/pages/shared/EntryDetail";
import type { Role } from "@/app/lib/constants";

const ALL_ROLES: Role[] = ["cashier", "executive_producer", "accountant", "producer", "admin"];

export default function EntryDetailPage() {
  return (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <EntryDetail />
    </ProtectedRoute>
  );
}
