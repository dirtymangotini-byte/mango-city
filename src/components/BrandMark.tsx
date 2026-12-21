export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="9" fill="#ffa23a" />
      <circle cx="23.5" cy="8.5" r="4" fill="#0c1b17" />
      <path d="M5.5 18.5 16 9.5l10.5 9V27h-21z" fill="#0c1b17" />
      <rect x="13" y="19" width="6" height="8" rx="1.2" fill="#ffa23a" />
    </svg>
  );
}
