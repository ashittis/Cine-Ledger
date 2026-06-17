"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/context/AuthContext";
import { api, ApiError } from "@/app/lib/api";
import { ROLE_HOME } from "@/app/lib/constants";
import type { AuthUser } from "@/app/context/AuthContext";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { toast } from "sonner";
import { ForgotPasswordDialog } from "@/app/components/layout/ForgotPasswordDialog";

export function Login() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await api.post<{ access_token: string; user: AuthUser }>(
        "/auth/login",
        { email, password }
      );
      login(data.access_token, data.user);
      router.push(ROLE_HOME[data.user.role]);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Login failed";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="min-h-screen grid lg:grid-cols-2 bg-background">
        {/* Left — marketing / brand panel */}
        <div className="hidden lg:flex flex-col justify-between p-12 bg-foreground text-background relative overflow-hidden">
          {/* Faint dotted grid background */}
          <div
            aria-hidden
            className="absolute inset-0 opacity-[0.04]"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, #FFFFFF 1px, transparent 0)",
              backgroundSize: "24px 24px",
            }}
          />

          {/* Cinema background illustration */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/cinema-bg.png"
            alt=""
            aria-hidden
            className="absolute inset-0 w-full h-full object-cover object-center opacity-[0.30] pointer-events-none select-none"
          />

          <div className="relative z-10">
            <span className="font-semibold text-[16px] tracking-[-0.02em]">
              Cine Ledger
            </span>
            <p className="text-[11px] uppercase tracking-[0.12em] text-background/60 mt-1">
              SVC PVT LTD
            </p>
          </div>

          <div className="relative z-10 max-w-md">
            <p className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em]">
              Every rupee, every department, every day — on one ledger.
            </p>
            <div className="h-px w-12 bg-background/20 my-6" />
            <p className="text-[12px] text-background/60">
              Production Finance Operating System
            </p>
          </div>

          <div className="relative z-10">
            <p className="text-[11px] text-background/40 font-mono tabular-nums">
              Cine Ledger · v0.1
            </p>
          </div>
        </div>

        {/* Right — sign-in form */}
        <div className="flex items-center justify-center p-6 lg:p-12">
          <div className="w-full max-w-[360px]">
            {/* Mobile wordmark */}
            <div className="lg:hidden mb-10">
              <span className="font-semibold text-[18px] tracking-[-0.02em] text-foreground">
                Cine Ledger
              </span>
              <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground mt-0.5">
                SVC PVT LTD
              </p>
            </div>

            <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground">
              Sign in
            </h1>
            <p className="text-[13px] text-muted-foreground mt-1">
              Continue to Cine Ledger
            </p>

            <form onSubmit={handleSubmit} className="space-y-3 mt-8">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-[12px] font-medium text-foreground">
                  Email address
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@production.com"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(null); }}
                  required
                  autoComplete="email"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="text-[12px] font-medium text-foreground">
                    Password
                  </Label>
                  <button
                    type="button"
                    onClick={() => setForgotOpen(true)}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(null); }}
                  required
                  autoComplete="current-password"
                  className={error ? "border-red-400 focus-visible:ring-red-400" : ""}
                />
                {error && (
                  <p className="text-[12px] text-red-500 mt-1">{error}</p>
                )}
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full h-9 mt-2"
              >
                {loading ? "Signing in…" : "Sign in"}
              </Button>
            </form>

            <p className="text-[11px] text-muted-foreground mt-6 text-center">
              Need access? Contact your admin.
            </p>
          </div>
        </div>
      </div>

      <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} />
    </>
  );
}
