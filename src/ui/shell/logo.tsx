export function LogoMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <circle cx="22" cy="21" r="11" fill="#C8A75E" />
      <circle cx="44" cy="17" r="7" fill="#EC4899" />
      <circle cx="38" cy="41" r="16" fill="#A855F7" />
      <circle cx="38" cy="41" r="6" fill="#F5F3FF" fillOpacity=".9" />
    </svg>
  );
}

export function Logo({ subtitle = true }: { subtitle?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="leading-tight">
        <span className="block text-lg font-semibold tracking-tight">CIS Connect</span>
        {subtitle && <span className="block text-[10px] text-muted">Communication interne · CIS Congo</span>}
      </span>
    </span>
  );
}
