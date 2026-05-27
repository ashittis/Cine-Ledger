"use client";

import { useRouter } from "next/navigation";
import { FileQuestion } from "lucide-react";
import { Button } from "@/app/components/ui/button";

export default function NotFound() {
  const router = useRouter();

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-[360px] bg-card border border-border rounded-lg shadow-[0_1px_2px_rgba(10,14,26,0.04)] p-8 flex flex-col items-center text-center">
        <div className="w-12 h-12 rounded-full bg-secondary flex items-center justify-center">
          <FileQuestion size={20} strokeWidth={1.5} className="text-muted-foreground" />
        </div>
        <h1 className="mt-4 text-[16px] font-semibold tracking-[-0.01em] text-foreground">
          Page not found
        </h1>
        <p className="mt-1.5 text-[12px] text-muted-foreground">
          This page doesn&apos;t exist or may have moved.
        </p>
        <Button className="mt-5 w-full" onClick={() => router.push("/")}>
          Go to home
        </Button>
      </div>
    </div>
  );
}
