import { formatINR } from "@/app/lib/formatters";
import { cn } from "@/app/components/ui/utils";

interface AmountDisplayProps {
  amount: number | string | undefined | null;
  className?: string;
  muted?: boolean;
}

export function AmountDisplay({ amount, className, muted }: AmountDisplayProps) {
  return (
    <span
      className={cn(
        "font-mono tabular-nums text-right",
        muted ? "text-gray-400" : "text-[#1A2B4A]",
        className
      )}
    >
      {formatINR(amount)}
    </span>
  );
}
