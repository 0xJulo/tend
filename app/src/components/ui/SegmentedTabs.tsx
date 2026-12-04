"use client";

interface SegmentedTabsProps<T extends string> {
  options: readonly [
    { value: T; label: string },
    { value: T; label: string },
  ];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * Two-option pill toggle matching Figma `Tend/Segmented Tabs` (50:364).
 */
export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: SegmentedTabsProps<T>) {
  return (
    <div
      className={`flex w-full items-center gap-1 rounded-full bg-tend-bg border border-tend-border p-1 ${className}`}
      role="tablist"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`h-9 flex-1 rounded-full font-ui text-[13px] font-semibold leading-none transition cursor-pointer ${
              active
                ? "bg-tend-accent text-tend-ink"
                : "bg-transparent text-tend-muted hover:text-tend-text"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
