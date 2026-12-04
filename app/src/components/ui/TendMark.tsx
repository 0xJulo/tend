interface TendMarkProps {
  size?: number;
  className?: string;
}

/**
 * Tend 4-petal green clover mark representing Creator 4 vaults.
 * Mirrors Figma `Tend/Mark` (50:319) with the four Tend Green shades.
 */
export function TendMark({ size = 35, className }: TendMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 35 35"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Top-left: Green 1 (#C2F78F) */}
      <path
        d="M8.225 0C3.682 0 0 3.682 0 8.225C0 12.768 3.682 16.45 8.225 16.45H16.45V8.225C16.45 3.682 12.768 0 8.225 0Z"
        fill="#C2F78F"
      />
      {/* Top-right: Green 2 (#8FE065) */}
      <path
        d="M26.775 0C22.232 0 18.55 3.682 18.55 8.225V16.45H26.775C31.318 16.45 35 12.768 35 8.225C35 3.682 31.318 0 26.775 0Z"
        fill="#8FE065"
      />
      {/* Bottom-left: Green 4 (#1F7A4D) */}
      <path
        d="M8.225 18.55C3.682 18.55 0 22.232 0 26.775C0 31.318 3.682 35 8.225 35C12.768 35 16.45 31.318 16.45 26.775V18.55H8.225Z"
        fill="#1F7A4D"
      />
      {/* Bottom-right: Green 3 (#4DB85C) */}
      <path
        d="M18.55 18.55V26.775C18.55 31.318 22.232 35 26.775 35C31.318 35 35 31.318 35 26.775C35 22.232 31.318 18.55 26.775 18.55H18.55Z"
        fill="#4DB85C"
      />
    </svg>
  );
}
