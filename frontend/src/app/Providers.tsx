"use client";

import { AuthProvider } from "@/app/context/AuthContext";
import { ConfirmDialogProvider } from "@/app/context/ConfirmDialog";
import { Toaster } from "sonner";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ConfirmDialogProvider>
        {children}
        <Toaster richColors position="top-right" />
      </ConfirmDialogProvider>
    </AuthProvider>
  );
}
