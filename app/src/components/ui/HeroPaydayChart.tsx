"use client";

import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

interface StackedWeek {
  week: string;
  /** Value already at or below the active High-Water Mark (never charged again). */
  belowPeak: number;
  /** New profit above High-Water Mark kept by the investor (90%). */
  newInvestorProfit: number;
  /** Creator's 8% share of new profit above High-Water Mark (80% of 10% fee). */
  creatorCap: number;
  paid: boolean;
  topLabel: string;
}

const STACKED_DATA: StackedWeek[] = [
  {
    week: "Thu W1",
    belowPeak: 0,
    newInvestorProfit: 174,
    creatorCap: 16,
    paid: true,
    topLabel: "8% paid",
  },
  {
    week: "Thu W2",
    belowPeak: 105,
    newInvestorProfit: 0,
    creatorCap: 0,
    paid: false,
    topLabel: "0% fee",
  },
  {
    week: "Thu W3",
    belowPeak: 145,
    newInvestorProfit: 0,
    creatorCap: 0,
    paid: false,
    topLabel: "0% fee",
  },
  {
    week: "Thu W4",
    belowPeak: 190,
    newInvestorProfit: 108,
    creatorCap: 12,
    paid: true,
    topLabel: "8% paid",
  },
];

/** Draw a rectangle with independent top/bottom corner radii so stacked layers fuse cleanly. */
function roundedBarPath(
  x: number,
  y: number,
  w: number,
  h: number,
  rt: number,
  rb: number,
): string {
  const rTop = Math.min(rt, w / 2, h / 2);
  const rBot = Math.min(rb, w / 2, h / 2);
  return [
    `M ${x + rTop},${y}`,
    `H ${x + w - rTop}`,
    rTop ? `Q ${x + w},${y} ${x + w},${y + rTop}` : "",
    `V ${y + h - rBot}`,
    rBot ? `Q ${x + w},${y + h} ${x + w - rBot},${y + h}` : "",
    `H ${x + rBot}`,
    rBot ? `Q ${x},${y + h} ${x},${y + h - rBot}` : "",
    `V ${y + rTop}`,
    rTop ? `Q ${x},${y} ${x + rTop},${y}` : "",
    "Z",
  ].join(" ");
}

interface CustomBarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  payload?: StackedWeek;
}

function BelowPeakShape({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  fill = "#2E323D",
  payload,
}: CustomBarShapeProps) {
  if (height <= 0 || width <= 0) return null;
  const rt = payload?.paid ? 0 : 8;
  return <path d={roundedBarPath(x, y, width, height, rt, 0)} fill={fill} />;
}

function NewProfitShape({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  fill = "#294F36",
}: CustomBarShapeProps) {
  if (height <= 0 || width <= 0) return null;
  return (
    <g>
      <path d={roundedBarPath(x, y, width, height, 0, 0)} fill={fill} />
      {height >= 34 && (
        <text
          x={x + width / 2}
          y={y + height - 12}
          textAnchor="middle"
          fill="#C2F78F"
          fillOpacity={0.85}
          fontSize={11}
          fontWeight={500}
        >
          Share value ↑
        </text>
      )}
    </g>
  );
}

function CreatorCapShape({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  fill = "#A6F26B",
}: CustomBarShapeProps) {
  if (height <= 0 || width <= 0) return null;
  const visualHeight = Math.max(height, 22);
  return (
    <path d={roundedBarPath(x, y, width, visualHeight, 8, 0)} fill={fill} />
  );
}

interface TopLabelProps {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  value?: string | number | boolean | null;
  index?: number;
}

function renderPaidLabel({ x, y, width, value, index }: TopLabelProps) {
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    value === undefined ||
    value === null ||
    index === undefined
  ) {
    return null;
  }
  const item = STACKED_DATA[index];
  if (!item?.paid) return null;
  return (
    <text
      x={x + width / 2}
      y={y - 9}
      textAnchor="middle"
      fill="#A6F26B"
      fontSize={12}
      fontWeight={600}
    >
      {String(value)}
    </text>
  );
}

function renderDipLabel({ x, y, width, value, index }: TopLabelProps) {
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    value === undefined ||
    value === null ||
    index === undefined
  ) {
    return null;
  }
  const item = STACKED_DATA[index];
  if (!item || item.paid) return null;
  return (
    <text
      x={x + width / 2}
      y={y - 9}
      textAnchor="middle"
      fill="#8B918C"
      fontSize={12}
      fontWeight={500}
    >
      {String(value)}
    </text>
  );
}

interface PeakLabelProps {
  viewBox?: { x?: number; y?: number; width?: number };
}

function renderPeakLabel({ viewBox }: PeakLabelProps) {
  if (
    !viewBox ||
    viewBox.x === undefined ||
    viewBox.y === undefined ||
    !viewBox.width
  ) {
    return null;
  }
  const startX = viewBox.x + viewBox.width * 0.245;
  const endX = viewBox.x + viewBox.width;
  const labelX = viewBox.x + viewBox.width * 0.49;

  return (
    <g>
      <line
        x1={startX}
        y1={viewBox.y}
        x2={endX}
        y2={viewBox.y}
        stroke="#8B918C"
        strokeOpacity={0.6}
        strokeWidth={1.25}
        strokeDasharray="4 4"
      />
      <text
        x={labelX}
        y={viewBox.y - 9}
        textAnchor="middle"
        fill="#8B918C"
        fontSize={11}
        fontWeight={500}
      >
        W1 Peak (HWM)
      </text>
    </g>
  );
}

export function HeroPaydayChart() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="flex flex-col gap-3">
      {/* Full-width stacked bars with flush seams and aligned HWM reference line */}
      <div className="h-[360px] w-full min-w-0">
        {mounted ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              key="payday-stacked-v4"
              data={STACKED_DATA}
              margin={{ top: 24, right: 0, left: 0, bottom: 0 }}
              barCategoryGap="4%"
            >
              <XAxis
                dataKey="week"
                axisLine={{ stroke: "rgba(255, 255, 255, 0.12)", strokeWidth: 1 }}
                tickLine={false}
                tick={{ fill: "#8B918C", fontSize: 12 }}
                dy={8}
              />
              <YAxis hide domain={[0, 320]} />

              {/* W1 peak (HWM) dashed line projecting forward from W1 across W2, W3, and W4's slate/green split */}
              <ReferenceLine
                y={190}
                stroke="none"
                label={renderPeakLabel}
              />

              {/* Layer 1: Value at or below HWM (protected, 0% fee) */}
              <Bar
                key="belowPeak"
                dataKey="belowPeak"
                stackId="gain"
                fill="#2E323D"
                shape={<BelowPeakShape />}
                isAnimationActive={false}
              >
                <LabelList dataKey="topLabel" content={renderDipLabel} />
              </Bar>

              {/* Layer 2: New profit above HWM kept by investor */}
              <Bar
                key="newInvestorProfit"
                dataKey="newInvestorProfit"
                stackId="gain"
                fill="#294F36"
                shape={<NewProfitShape />}
                isAnimationActive={false}
              />

              {/* Layer 3: Creator's 8% payout slice fused seamlessly on top */}
              <Bar
                key="creatorCap"
                dataKey="creatorCap"
                stackId="gain"
                fill="#A6F26B"
                shape={<CreatorCapShape />}
                isAnimationActive={false}
              >
                <LabelList dataKey="topLabel" content={renderPaidLabel} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full w-full rounded-[8px] bg-tend-panel/20" />
        )}
      </div>

      <p className="pt-1 text-[13px] text-tend-muted leading-relaxed">
        Creators receive 8% of{" "}
        <strong className="font-semibold text-tend-text">
          the total profits of their vault
        </strong>{" "}
        if it passes the high-water mark. The more followers and investors, the
        more creator rewards.
      </p>
    </div>
  );
}
