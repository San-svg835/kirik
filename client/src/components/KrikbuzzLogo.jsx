export function KrikbuzzLogo({ compact = false }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      {/* Custom Cricket Stumps + Seam Emblem */}
      <svg
        viewBox="0 0 40 40"
        className="h-9 w-9 shrink-0"
        role="img"
        aria-label="Krikbuzz Live logo"
      >
        <rect width="40" height="40" rx="10" fill="var(--kb-primary)" />
        {/* Three stumps */}
        <rect x="11" y="13" width="2.4" height="17" rx="1" fill="#FFFFFF" opacity="0.92" />
        <rect x="16.5" y="13" width="2.4" height="17" rx="1" fill="#FFFFFF" opacity="0.92" />
        <rect x="22" y="13" width="2.4" height="17" rx="1" fill="#FFFFFF" opacity="0.92" />
        {/* Bails */}
        <rect x="10.5" y="11" width="6.5" height="1.8" rx="0.9" fill="#FFFFFF" />
        <rect x="18.2" y="11" width="6.5" height="1.8" rx="0.9" fill="#FFFFFF" />
        {/* Cricket ball with seam */}
        <circle cx="27.5" cy="23.5" r="7" fill="var(--kb-accent)" stroke="#FFFFFF" strokeWidth="1.5" />
        <path
          d="M24 19.5c2 2.5 2 5.5 0 8M31 19.5c-2 2.5-2 5.5 0 8"
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeDasharray="1.8 1.4"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      {!compact && (
        <div className="leading-none">
          <span className="block text-base font-extrabold tracking-tight text-kb-text">
            Krikbuzz <span className="text-kb-accent">Live</span>
          </span>
          <span className="mt-0.5 block text-[9px] font-bold uppercase tracking-widest text-kb-muted">
            Cricket Hub
          </span>
        </div>
      )}
    </div>
  );
}
