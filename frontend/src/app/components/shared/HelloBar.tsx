"use client";

import { useAuth } from "@/app/context/AuthContext";
import { ExternalLink } from "lucide-react";

interface HelloBarProps {
  /** Optional small pill on the right. Defaults to a "What's new" stub. */
  action?: { label: string; onClick?: () => void };
}

export function HelloBar({ action }: HelloBarProps) {
  const { user } = useAuth();
  const firstName = user?.name ?? "there";
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateStr = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#D4F5C5] via-[#B6E89F] to-[#9EDB78] px-7 py-7 min-h-[120px] flex items-center">
      {/* Foreground content */}
      <div className="relative z-10 flex-1 min-w-0">
        <p className="text-[12px] text-emerald-900/70 font-medium">{dateStr}</p>
        <h1 className="mt-1 text-[26px] sm:text-[28px] font-semibold tracking-[-0.02em] text-emerald-950">
          {greeting}, {firstName}
        </h1>
      </div>

      {/* Optional action pill */}
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="relative z-10 hidden md:inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/70 hover:bg-white text-emerald-950 text-[12px] font-medium border border-emerald-900/10 backdrop-blur transition-colors flex-shrink-0"
        >
          <span className="w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[8px] font-bold">
            ★
          </span>
          {action.label}
          <ExternalLink size={11} strokeWidth={1.75} />
        </button>
      )}

      {/* Decorative illustration — abstract finance "ledger" shapes */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-[55%] max-w-[640px] opacity-90"
      >
        <svg
          viewBox="0 0 640 200"
          className="h-full w-full"
          preserveAspectRatio="xMaxYMid slice"
        >
          {/* Large soft circles for depth */}
          <circle cx="560" cy="100" r="180" fill="#7CC962" opacity="0.35" />
          <circle cx="420" cy="40" r="80" fill="#65B847" opacity="0.25" />
          <circle cx="600" cy="180" r="110" fill="#A6E075" opacity="0.55" />

          {/* Stacked "ledger sheets" — three rotated rounded rectangles */}
          <g transform="translate(340, 30) rotate(-8)">
            <rect width="160" height="120" rx="10" fill="#FFFFFF" opacity="0.55" />
            <line x1="14" y1="22" x2="146" y2="22" stroke="#0A0E1A" strokeOpacity="0.18" strokeWidth="2" strokeLinecap="round" />
            <line x1="14" y1="40" x2="120" y2="40" stroke="#0A0E1A" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
            <line x1="14" y1="58" x2="130" y2="58" stroke="#0A0E1A" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
            <line x1="14" y1="76" x2="100" y2="76" stroke="#0A0E1A" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
            <line x1="14" y1="94" x2="140" y2="94" stroke="#0A0E1A" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
          </g>

          <g transform="translate(420, 50) rotate(6)">
            <rect width="160" height="120" rx="10" fill="#FFFFFF" opacity="0.85" />
            <rect x="14" y="14" width="58" height="10" rx="3" fill="#0A0E1A" opacity="0.25" />
            <line x1="14" y1="40" x2="146" y2="40" stroke="#0A0E1A" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
            <line x1="14" y1="58" x2="120" y2="58" stroke="#0A0E1A" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
            <line x1="14" y1="76" x2="130" y2="76" stroke="#0A0E1A" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
            <rect x="92" y="90" width="54" height="18" rx="4" fill="#10B981" opacity="0.85" />
          </g>

          {/* Coin stack */}
          <g transform="translate(245, 110)">
            <ellipse cx="0" cy="0" rx="34" ry="10" fill="#F59E0B" opacity="0.9" />
            <ellipse cx="0" cy="-12" rx="34" ry="10" fill="#FBBF24" opacity="0.9" />
            <ellipse cx="0" cy="-24" rx="34" ry="10" fill="#FCD34D" opacity="0.95" />
            <ellipse cx="0" cy="-30" rx="34" ry="10" fill="#FDE68A" />
            <text x="0" y="-27" textAnchor="middle" fontSize="14" fontWeight="700" fill="#92400E">₹</text>
          </g>

          {/* Trend line going up */}
          <g transform="translate(120, 130)" stroke="#065F46" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="0,40 25,30 55,35 85,15 115,20 145,5" opacity="0.6" />
            <circle cx="145" cy="5" r="4" fill="#065F46" stroke="none" opacity="0.6" />
          </g>
        </svg>
      </div>
    </div>
  );
}
