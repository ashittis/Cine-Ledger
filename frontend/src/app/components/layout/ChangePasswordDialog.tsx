"use client";

import { useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/app/lib/api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { cn } from "@/app/components/ui/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface Errors {
  current?: string;
  next?: string;
  confirm?: string;
}

export function ChangePasswordDialog({ open, onOpenChange }: Props) {
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);

  const reset = () => {
    setForm({ current: "", next: "", confirm: "" });
    setErrors({});
  };

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    setErrors((er) => ({ ...er, [field]: undefined }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Errors = {};

    if (form.next.length < 8)
      errs.next = "Password must be at least 8 characters.";
    if (form.next !== form.confirm)
      errs.confirm = "Passwords don't match.";

    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }

    setLoading(true);
    try {
      await api.post("/auth/change-password", {
        current_password: form.current,
        new_password: form.next,
      });
      toast.success("Password changed successfully");
      onOpenChange(false);
      reset();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Failed to change password";
      // "Current password is incorrect" → show inline on that field
      if (message.toLowerCase().includes("current") || message.toLowerCase().includes("incorrect")) {
        setErrors({ current: "Incorrect password. Please try again." });
      } else {
        setErrors({ current: message });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change Password</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">

          <div className="space-y-1.5">
            <Label className="text-[12px]">Current Password</Label>
            <Input
              type="password"
              value={form.current}
              onChange={set("current")}
              required
              className={cn(errors.current && "border-red-400 focus-visible:ring-red-400")}
            />
            {errors.current && (
              <p className="text-[11px] text-red-500">{errors.current}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-[12px]">New Password</Label>
            <Input
              type="password"
              value={form.next}
              onChange={set("next")}
              required
              placeholder="Min. 8 characters"
              className={cn(errors.next && "border-red-400 focus-visible:ring-red-400")}
            />
            {errors.next && (
              <p className="text-[11px] text-red-500">{errors.next}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-[12px]">Confirm New Password</Label>
            <Input
              type="password"
              value={form.confirm}
              onChange={set("confirm")}
              required
              className={cn(errors.confirm && "border-red-400 focus-visible:ring-red-400")}
            />
            {errors.confirm && (
              <p className="text-[11px] text-red-500">{errors.confirm}</p>
            )}
          </div>

          <DialogFooter className="pt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Saving…" : "Update Password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
