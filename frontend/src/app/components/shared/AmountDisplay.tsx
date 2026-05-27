import { formatINR } from "@/app/lib/formatters";
import { cn } from "@/app/components/ui/utils";

type AmountSize = "sm" | "md" | "lg" | "xl";
type AmountAlign = "right" | "left";

interface AmountDisplayProps {
  amount: number | string | undefined | null;
  className?: string;
  muted?: boolean;
  align?: AmountAlign;
  size?: AmountSize;
}

const SIZE_CLASS: Record<AmountSize, string> = {
  sm: "text-[12px]",
  md: "text-[13px]",
  lg: "text-[15px]",
  xl: "text-[22px] tracking-[-0.01em]",
};

export function AmountDisplay({
  amount,
  className,
  muted,
  align = "right",
  size = "md",
}: AmountDisplayProps) {
  return (
    <span
      className={cn(
        "font-mono tabular-nums inline-block",
        SIZE_CLASS[size],
        align === "right" ? "text-right" : "text-left",
        muted ? "text-muted-foreground" : "text-foreground",
        className
      )}
    >
      {formatINR(amount)}
    </span>
  );
}
