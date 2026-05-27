"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";

export function useNotifications() {
  const { user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchCount = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.get<{ count: number }>("/notifications/unread-count");
      setUnreadCount(data.count);
    } catch {}
  }, [user]);

  useEffect(() => {
    fetchCount();
    const interval = setInterval(fetchCount, 30000);
    return () => clearInterval(interval);
  }, [fetchCount]);

  const markAllRead = async () => {
    await api.patch("/notifications/read-all");
    setUnreadCount(0);
  };

  return { unreadCount, refetch: fetchCount, markAllRead };
}
