export function TeamFlag({ code = '', name = '', size = 'md' }) {
  const short = String(code || '').toUpperCase();
  const dims = size === 'lg' ? 'h-12 w-12' : size === 'sm' ? 'h-6 w-6' : 'h-9 w-9';

  if (short === 'IND') {
    return (
      <svg viewBox="0 0 36 24" className={`${dims} shrink-0 rounded-md border border-kb-border object-cover`} role="img" aria-label={name || 'India flag'}>
        <rect width="36" height="8" fill="#FF9933" />
        <rect y="8" width="36" height="8" fill="#FFFFFF" />
        <rect y="16" width="36" height="8" fill="#138808" />
        <circle cx="18" cy="12" r="3" fill="none" stroke="#000080" strokeWidth="1" />
      </svg>
    );
  }
  if (short === 'AUS') {
    return (
      <svg viewBox="0 0 36 24" className={`${dims} shrink-0 rounded-md border border-kb-border object-cover`} role="img" aria-label={name || 'Australia flag'}>
        <rect width="36" height="24" fill="#012169" />
        <rect width="16" height="10" fill="#FFFFFF" opacity="0.2" />
        <path d="M0 0L16 10M16 0L0 10" stroke="#FFFFFF" strokeWidth="1.5" />
        <path d="M8 0V10M0 5H16" stroke="#C8102E" strokeWidth="1.5" />
        <circle cx="27" cy="7" r="1.3" fill="#FFFFFF" />
        <circle cx="24" cy="13" r="1.3" fill="#FFFFFF" />
        <circle cx="30" cy="13" r="1.3" fill="#FFFFFF" />
        <circle cx="27" cy="18" r="1.3" fill="#FFFFFF" />
        <circle cx="8" cy="17" r="2" fill="#FFFFFF" />
      </svg>
    );
  }
  if (short === 'ENG') {
    return (
      <svg viewBox="0 0 36 24" className={`${dims} shrink-0 rounded-md border border-kb-border object-cover`} role="img" aria-label={name || 'England flag'}>
        <rect width="36" height="24" fill="#FFFFFF" />
        <rect x="15" width="6" height="24" fill="#CE1124" />
        <rect y="9" width="36" height="6" fill="#CE1124" />
      </svg>
    );
  }
  if (short === 'SA') {
    return (
      <svg viewBox="0 0 36 24" className={`${dims} shrink-0 rounded-md border border-kb-border object-cover`} role="img" aria-label={name || 'South Africa flag'}>
        <rect width="36" height="12" fill="#E03C31" />
        <rect y="12" width="36" height="12" fill="#001489" />
        <path d="M0 0L16 12L0 24" fill="#007749" />
        <path d="M0 4L10 12L0 20" fill="#000000" />
      </svg>
    );
  }

  return (
    <span className={`${dims} inline-flex shrink-0 items-center justify-center rounded-md border border-kb-border bg-kb-secondary text-xs font-bold text-kb-text`}>
      {short || '🏏'}
    </span>
  );
}
