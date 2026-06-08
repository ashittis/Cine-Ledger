"use client";

import { ProtectedRoute } from "@/app/ProtectedRoute";
import { RoleProjectPicker } from "@/app/components/shared/RoleProjectPicker";

export default function RoleHomePage() {
  return (
    <ProtectedRoute allowedRoles={["finance_controller"]}>
      <RoleProjectPicker basePath="/finance-controller" />
    </ProtectedRoute>
  );
}
