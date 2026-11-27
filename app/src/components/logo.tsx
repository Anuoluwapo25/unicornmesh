export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id="gm-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3ee8a5" />
          <stop offset="1" stopColor="#9d8cff" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="#0f1218" />
      <rect x=".5" y=".5" width="31" height="31" rx="8.5" fill="none" stroke="rgba(255,255,255,.1)" />
      <path d="M9 16 L22 9 M9 16 L22 16 M9 16 L22 23" stroke="url(#gm-g)" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="9" cy="16" r="3.2" fill="#3ee8a5" />
      <circle cx="22.5" cy="9" r="2.2" fill="#9d8cff" />
      <circle cx="22.5" cy="16" r="2.2" fill="#5cb8ff" />
      <circle cx="22.5" cy="23" r="2.2" fill="#ffb547" />
    </svg>
  );
}
