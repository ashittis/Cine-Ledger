import { ProtectedRoute } from "@/app/ProtectedRoute";
import { DailySheetViewer } from "@/app/pages/shared/DailySheetViewer";
import type { Role } from "@/app/lib/constants";

const ALL_ROLES: Role[] = ["accountant", "executive_producer", "accounts_team", "producer", "admin", "audit", "finance_controller", "ceo"];

export default function DailySheetPage() {
  return (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <DailySheetViewer />
    </ProtectedRoute>
  );
}
