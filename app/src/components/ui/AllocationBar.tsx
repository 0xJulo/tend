export type AllocationBarSize = "md" | "sm" | "micro";

export const TEND_ASSET_COLORS = [
  "bg-tend-green-1",
  "bg-tend-green-2",
  "bg-tend-green-3",
  "bg-tend-green-4",
] as const;

export const TEND_ASSET_HEX = [
  "#C2F78F",
  "#8FE065",
  "#4DB85C",
  "#1F7A4D",
] as const;

interface AllocationBarProps {
  /** Four weights in basis points (sum = 10_000) or percentages (sum = 100). */
  weights: readonly number[];
  size?: AllocationBarSize;
  className?: string;
}

/**
 * Converts 4 arbitrary weights into exactly 20 pill counts using largest-remainder
 * allocation so non-5% weights still render cleanly with 20 segments.
 */
function weightsTo20Pills(weights: readonly number[]): number[] {
  const total = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (total <= 0) return [5, 5, 5, 5];

  const exact = weights.map((w) => (Math.max(0, w) / total) * 20);
  const floors = exact.map((v) => Math.floor(v));
  const remainder = 20 - floors.reduce((a, b) => a + b, 0);

  const order = exact
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => b.frac - a.frac);

  for (let k = 0; k < remainder; k++) {
    floors[order[k % order.length].i] += 1;
  }
  return floors;
}

const sizeClasses: Record<AllocationBarSize, { row: string; pill: string }> = {
  md: { row: "gap-1 h-[14px]", pill: "rounded-[6px]" },
  sm: { row: "gap-[3px] h-[12px]", pill: "rounded-[5px]" },
  micro: { row: "gap-[3px] h-[7px]", pill: "rounded-[4px]" },
};

/**
 * Signature 20-pill monotonic Tend Green allocation bar (5% per pill).
 * Mirrors Figma `Tend/Allocation Bar` (50:431).
 */
export function AllocationBar({
  weights,
  size = "md",
  className = "",
}: AllocationBarProps) {
  const counts = weightsTo20Pills(weights);
  const segments: number[] = [];
  counts.forEach((count, assetIdx) => {
    for (let i = 0; i < count; i++) {
      segments.push(assetIdx);
    }
  });

  return (
    <div
      className={`flex w-full items-center ${sizeClasses[size].row} ${className}`}
      role="img"
      aria-label="Vault 4-asset allocation bar"
    >
      {segments.map((assetIdx, i) => (
        <span
          key={i}
          className={`h-full flex-1 ${sizeClasses[size].pill} ${TEND_ASSET_COLORS[assetIdx % 4]}`}
        />
      ))}
    </div>
  );
}
