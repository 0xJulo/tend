import type { ButtonHTMLAttributes } from "react";

export type PillButtonVariant = "primary" | "secondary" | "ghost";
export type PillButtonSize = "md" | "sm";

export interface PillButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PillButtonVariant;
  size?: PillButtonSize;
  fullWidth?: boolean;
}

const variantClasses: Record<PillButtonVariant, string> = {
  primary:
    "bg-tend-accent border border-tend-accent text-tend-ink hover:brightness-105 active:brightness-95",
  secondary:
    "bg-tend-chip border border-tend-border text-tend-text hover:bg-tend-chip-active",
  ghost:
    "bg-transparent border border-tend-border text-tend-muted hover:text-tend-text hover:bg-tend-chip/50",
};

const sizeClasses: Record<PillButtonSize, string> = {
  md: "h-[44px] px-6 text-[15px]",
  sm: "h-[36px] px-4 text-[13px]",
};

/**
 * Pill CTA button matching Figma `Tend/Button` (50:335).
 */
export function PillButton({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
  type = "button",
  ...props
}: PillButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-ui font-semibold leading-none transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...props}
    />
  );
}
