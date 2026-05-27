"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/context/AuthContext";
import type { Role } from "@/app/lib/constants";
import { ROLE_HOME } from "@/app/lib/constants";
import { AppShell } from "@/app/components/layout/AppShell";

export function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles: Role[];
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    if (user === null) {
      router.replace("/login");
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      router.replace(ROLE_HOME[user.role]);
    }
  }, [user, allowedRoles, router, mounted]);

  if (!mounted || !user) return null;
  if (!allowedRoles.includes(user.role)) return null;

  return <AppShell>{children}</AppShell>;
}
