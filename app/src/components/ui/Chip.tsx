import type { ReactNode } from "react";

export type ChipTone = "default" | "active" | "accent" | "warning" | "dot";

export interface ChipProps {
  children: ReactNode;
  tone?: ChipTone;
  className?: string;
}

const toneClasses: Record<ChipTone, string> = {
  default: "bg-tend-chip border border-tend-border text-tend-muted",
  active: "bg-tend-chip-active border border-tend-border text-tend-text",
  accent: "bg-tend-chip border border-tend-accent text-tend-accent",
  warning: "bg-tend-warn-bg border border-transparent text-tend-warn",
  dot: "bg-tend-chip border border-tend-border text-tend-text",
};

/**
 * Status badge, range selector chip, or tag pill matching Figma `Tend/Chip` (50:350).
 */
export function Chip({ children, tone = "default", className = "" }: ChipProps) {
  return (
    <span
      className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium leading-none whitespace-nowrap ${toneClasses[tone]} ${className}`}
    >
      {tone === "dot" && (
        <span
          className="h-1.5 w-1.5 rounded-full bg-tend-accent shrink-0"
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}
