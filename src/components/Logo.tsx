import Link from "next/link";

export function Logo({ href = "/", compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5" aria-label="KARO home">
      <span className="relative flex size-8 items-center justify-center rounded-[10px] bg-accent text-accent-ink shadow-[0_0_24px_-6px_rgba(199,230,107,0.7)]">
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" aria-hidden>
          <path d="M6 4.5v15M6 12l8.5-7.5M9.6 11.2 16.5 19.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {!compact ? (
        <span className="text-[19px] leading-none font-extrabold tracking-[0.14em] text-ink">
          KARO<span className="text-accent">.</span>
        </span>
      ) : null}
    </Link>
  );
}
