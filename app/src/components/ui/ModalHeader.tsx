"use client";

interface ModalHeaderProps {
  title: string;
  subtitle?: string;
  onClose?: () => void;
}

/**
 * Dialog header with title, subtitle, and circular dismiss button.
 * Mirrors Figma `Tend/Modal Header` (50:474).
 */
export function ModalHeader({ title, subtitle, onClose }: ModalHeaderProps) {
  return (
    <div className="flex w-full items-start justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-[20px] font-semibold tracking-[0.02em] text-tend-text leading-tight">
          {title}
        </h2>
        {subtitle && (
          <p className="text-[13px] text-tend-muted leading-snug">{subtitle}</p>
        )}
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tend-chip border border-tend-border text-tend-muted hover:text-tend-text hover:bg-tend-chip-active transition cursor-pointer"
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 14 14"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M10.5 3.5L3.5 10.5M3.5 3.5L10.5 10.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
