export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden fill="none">
      {/* Dark pill background */}
      <rect width="32" height="32" rx="9" fill="#111118" />
      <rect width="32" height="32" rx="9" fill="url(#lm-grad)" fillOpacity="0.6" />
      {/* Unicorn horn — stylised U shape opening upward */}
      <path
        d="M10 22 C10 14 13.5 10 16 8 C18.5 10 22 14 22 22"
        stroke="url(#lm-stroke)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {/* Mesh dots */}
      <circle cx="16" cy="8" r="2" fill="#a78bfa" />
      <circle cx="10" cy="22" r="1.5" fill="#7c3aed" fillOpacity="0.7" />
      <circle cx="22" cy="22" r="1.5" fill="#7c3aed" fillOpacity="0.7" />
      {/* Connecting lines for 'mesh' feel */}
      <line x1="10" y1="22" x2="22" y2="22" stroke="url(#lm-h)" strokeWidth="1.2" strokeLinecap="round" />
      <defs>
        <linearGradient id="lm-grad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7c3aed" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
        <linearGradient id="lm-stroke" x1="10" y1="8" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop stopColor="#c4b5fd" />
          <stop offset="1" stopColor="#818cf8" />
        </linearGradient>
        <linearGradient id="lm-h" x1="10" y1="22" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7c3aed" stopOpacity="0.3" />
          <stop offset="0.5" stopColor="#a78bfa" stopOpacity="0.7" />
          <stop offset="1" stopColor="#7c3aed" stopOpacity="0.3" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span
        style={{
          fontSize: "16px",
          fontWeight: 700,
          letterSpacing: "-0.025em",
          background: "linear-gradient(135deg, #f2f2f8 30%, #a78bfa)",
          WebkitBackgroundClip: "text",
          WebkitTextFillColor: "transparent",
          backgroundClip: "text",
        }}
      >
        UnicornMesh
      </span>
    </span>
  );
}
