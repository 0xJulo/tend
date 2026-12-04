import type { HTMLAttributes } from "react";

/**
 * Primary Tend dark surface card (`#1C1F25`, 5% white hairline, `20px` radius).
 */
export function TendCard({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-[20px] bg-tend-card border border-tend-card-border ${className}`}
      {...props}
    />
  );
}

/**
 * Inset panel surface (`#252930`, `#3A3C42` border, `12px` radius).
 * Used for charts, input boxes, split grids, and stat tiles.
 */
export function TendPanel({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-[12px] bg-tend-panel border border-tend-border ${className}`}
      {...props}
    />
  );
}
