"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/app/lib/api";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { toast } from "sonner";

export function ResetPassword() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    if (!token) {
      setError("Invalid reset link. Please request a new one.");
      return;
    }

    setLoading(true);
    try {
      await api.post("/auth/reset-password", { token, new_password: newPassword });
      toast.success("Password reset — sign in with your new password");
      router.push("/login");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Failed to reset password.";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-background">
      {/* Left panel — same branding as Login */}
      <div className="hidden lg:flex flex-col justify-between p-12 bg-foreground text-background relative overflow-hidden">
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage: "radial-gradient(circle at 1px 1px, #FFFFFF 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/cinema-bg.png"
          alt=""
          aria-hidden
          className="absolute inset-0 w-full h-full object-cover object-center opacity-[0.13] pointer-events-none select-none"
        />

        <div className="relative z-10">
          <span className="font-semibold text-[16px] tracking-[-0.02em]">Cine Ledger</span>
          <p className="text-[11px] uppercase tracking-[0.12em] text-background/60 mt-1">SVC PVT LTD</p>
        </div>

        <div className="relative z-10 max-w-md">
          <p className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em]">
            Every rupee, every department, every day — on one ledger.
          </p>
          <div className="h-px w-12 bg-background/20 my-6" />
          <p className="text-[12px] text-background/60">Production Finance Operating System</p>
        </div>

        <div className="relative z-10">
          <p className="text-[11px] text-background/40 font-mono tabular-nums">Cine Ledger · v0.1</p>
        </div>
      </div>

      {/* Right — reset form */}
      <div className="flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-[360px]">
          <div className="lg:hidden mb-10">
            <span className="font-semibold text-[18px] tracking-[-0.02em] text-foreground">Cine Ledger</span>
            <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground mt-0.5">SVC PVT LTD</p>
          </div>

          <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground">
            Set new password
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Choose a strong password for your account.
          </p>

          {!token ? (
            <div className="mt-8 p-4 rounded-md bg-red-50 border border-red-200">
              <p className="text-[13px] text-red-600">
                This reset link is missing or invalid. Please request a new one from the login page.
              </p>
              <button
                onClick={() => router.push("/login")}
                className="mt-3 text-[12px] text-primary hover:underline"
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3 mt-8">
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-foreground">New password</Label>
                <Input
                  type="password"
                  placeholder="Min. 8 characters"
                  value={newPassword}
                  onChange={(e) => { setNewPassword(e.target.value); setError(null); }}
                  required
                  autoFocus
                  autoComplete="new-password"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-foreground">Confirm password</Label>
                <Input
                  type="password"
                  placeholder="Repeat new password"
                  value={confirm}
                  onChange={(e) => { setConfirm(e.target.value); setError(null); }}
                  required
                  autoComplete="new-password"
                  className={error ? "border-red-400 focus-visible:ring-red-400" : ""}
                />
                {error && <p className="text-[12px] text-red-500 mt-1">{error}</p>}
              </div>

              <Button type="submit" disabled={loading} className="w-full h-9 mt-2">
                {loading ? "Saving…" : "Reset password"}
              </Button>

              <button
                type="button"
                onClick={() => router.push("/login")}
                className="w-full text-[11px] text-muted-foreground hover:text-foreground transition-colors mt-1"
              >
                Back to sign in
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
