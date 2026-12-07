interface SparklineChartProps {
  /** Normalized or raw share price series. */
  points: readonly number[];
  /** X-axis date labels (e.g. ["27 Oct", "2 Nov", ..., "26 Nov"]). */
  xLabels: readonly string[];
  /** Optional indices along `points` where creator rebalances happened. */
  rebalanceIndices?: readonly number[];
  /** Visual height of the SVG plot in pixels. */
  height?: number;
  /** Line color (defaults to Tend Accent #A6F26B). */
  strokeColor?: string;
}

/**
 * Clean SVG share-price chart matching Figma Discover & Vault Detail charts,
 * complete with horizontal gridlines, right-aligned Y-axis, X-axis labels,
 * and optional vertical dashed rebalance markers.
 */
export function SparklineChart({
  points,
  xLabels,
  rebalanceIndices = [],
  height = 190,
  strokeColor = "#A6F26B",
}: SparklineChartProps) {
  const safePoints = points.length >= 2 ? points : [1, 1];
  const minVal = Math.min(...safePoints);
  const maxVal = Math.max(...safePoints);
  const pad = Math.max((maxVal - minVal) * 0.14, 0.01);
  const yMin = minVal - pad;
  const yMax = maxVal + pad;

  const viewW = 600;
  const viewH = height;

  const coords = safePoints.map((val, i) => {
    const x = (i / (safePoints.length - 1)) * viewW;
    const y = viewH - ((val - yMin) / (yMax - yMin)) * viewH;
    return { x, y, val };
  });

  const linePath = coords
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L ${viewW} ${viewH} L 0 ${viewH} Z`;

  const yTicks = [0.15, 0.45, 0.78].map((frac) => {
    const y = frac * viewH;
    const val = yMax - frac * (yMax - yMin);
    return { y, label: val.toFixed(2) };
  });

  return (
    <div className="flex w-full gap-3">
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div className="relative w-full" style={{ height }}>
          <svg
            viewBox={`0 0 ${viewW} ${viewH}`}
            preserveAspectRatio="none"
            className="w-full h-full overflow-visible"
            role="img"
            aria-label="Share price performance chart"
          >
            {/* Horizontal grid lines */}
            {yTicks.map((t, idx) => (
              <line
                key={idx}
                x1={0}
                x2={viewW}
                y1={t.y}
                y2={t.y}
                stroke="#3A3C42"
                strokeWidth={1}
                strokeDasharray="2 5"
                opacity={0.65}
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {/* Rebalance vertical dashed markers */}
            {rebalanceIndices.map((idx) => {
              const pt = coords[idx];
              if (!pt) return null;
              return (
                <line
                  key={`rl-${idx}`}
                  x1={pt.x}
                  x2={pt.x}
                  y1={0}
                  y2={viewH}
                  stroke="#8F8F8F"
                  strokeWidth={1}
                  strokeDasharray="3 4"
                  opacity={0.45}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}

            {/* Subtle area fill */}
            <path d={areaPath} fill={strokeColor} opacity={0.08} />

            {/* Share price curve */}
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* Perfectly round HTML rebalance marker dots (never distorted by SVG aspect ratio) */}
          {rebalanceIndices.map((idx) => {
            const pt = coords[idx];
            if (!pt) return null;
            return (
              <span
                key={`rc-${idx}`}
                aria-hidden="true"
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-full bg-tend-panel border-2"
                style={{
                  left: `${(pt.x / viewW) * 100}%`,
                  top: `${(pt.y / viewH) * 100}%`,
                  borderColor: strokeColor,
                }}
              />
            );
          })}
        </div>

        {/* X-axis labels */}
        <div className="flex items-center justify-between font-ui text-[11px] text-tend-axis tabular-nums">
          {xLabels.map((lbl, i) => (
            <span key={i}>{lbl}</span>
          ))}
        </div>
      </div>

      {/* Right-aligned Y-axis */}
      <div
        className="relative w-8 shrink-0 font-ui text-[11px] text-tend-axis tabular-nums text-right"
        style={{ height }}
      >
        {yTicks.map((t, idx) => (
          <span
            key={idx}
            className="absolute right-0 -translate-y-1/2"
            style={{ top: t.y }}
          >
            {t.label}
          </span>
        ))}
      </div>
    </div>
  );
}
