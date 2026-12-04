import type { ReactNode } from "react";

export type KeyValueTone = "default" | "accent" | "warning" | "muted" | "link";

interface KeyValueRowProps {
  label: ReactNode;
  value: ReactNode;
  tone?: KeyValueTone;
  className?: string;
}

const valueToneClasses: Record<KeyValueTone, string> = {
  default: "text-tend-text",
  accent: "text-tend-accent",
  warning: "text-tend-warn",
  muted: "text-tend-muted",
  link: "text-tend-creator",
};

/**
 * Summary label/value row matching Figma `Tend/Key-Value Row` (50:444).
 */
export function KeyValueRow({
  label,
  value,
  tone = "default",
  className = "",
}: KeyValueRowProps) {
  return (
    <div
      className={`flex w-full items-center justify-between gap-4 text-[13px] leading-snug ${className}`}
    >
      <span className="text-tend-muted">{label}</span>
      <span className={`font-medium tabular-nums text-right ${valueToneClasses[tone]}`}>
        {value}
      </span>
    </div>
  );
}
