/** House with a heart: the FindDira mark. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo">
      <defs>
        <linearGradient id="fd-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14b8a6" />
          <stop offset="1" stopColor="#0f766e" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#fd-logo)" />
      <path d="M14 30 32 15l18 15v18a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3z" fill="#fff" />
      <path
        d="M32 45s-9-5.4-9-11.2c0-2.9 2.2-5 4.9-5 1.7 0 3.2.9 4.1 2.3.9-1.4 2.4-2.3 4.1-2.3 2.7 0 4.9 2.1 4.9 5C41 39.6 32 45 32 45z"
        fill="#ff6b57"
      />
    </svg>
  );
}
