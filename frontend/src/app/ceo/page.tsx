"use client";

import { ProtectedRoute } from "@/app/ProtectedRoute";
import { RoleProjectPicker } from "@/app/components/shared/RoleProjectPicker";

export default function RoleHomePage() {
  return (
    <ProtectedRoute allowedRoles={["ceo"]}>
      <RoleProjectPicker basePath="/ceo" />
    </ProtectedRoute>
  );
}
