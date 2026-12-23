export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="brand-mark">
      <rect width="64" height="64" rx="15" fill="#0f1620" stroke="rgba(255,255,255,0.08)" />
      <rect x="10" y="12" width="20" height="18" rx="5.5" fill="#c8f560" />
      <rect x="34" y="12" width="20" height="18" rx="5.5" fill="#263443" />
      <rect x="10" y="34" width="20" height="18" rx="5.5" fill="#263443" />
      <path d="M35 43.5 42 36l7 7.5-7 7.5-7-7.5Z" fill="#ffb340" />
    </svg>
  );
}

export function BrandLockup() {
  return (
    <div className="brand-lockup" aria-label="LumaCast Studio">
      <BrandMark size={32} />
      <div className="brand-words">
        <span className="brand-name">LUMACAST</span>
        <span className="brand-sub">STUDIO</span>
      </div>
    </div>
  );
}
