"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/context/AuthContext";
import { ROLE_HOME } from "@/app/lib/constants";

export default function RootPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!mounted) return;
    router.replace(user ? ROLE_HOME[user.role] : "/login");
  }, [user, router, mounted]);

  return null;
}
