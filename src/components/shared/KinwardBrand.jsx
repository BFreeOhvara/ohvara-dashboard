// P1134 — the Kinward Protection mark + name for pages leads and clients see (they only ever see Kinward, never
// Ohvara). The mark is kinwardprotection.com's img/mark.svg; the house takes the text colour so it reads in light and
// dark, the door keeps Kinward's gold (--kinward-gold, index.css).
export function KinwardBrand({ style }) {
  return (
    <p style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 24px', fontSize: 18, fontWeight: 600, letterSpacing: '0.02em', color: 'var(--text-primary)', ...style }}>
      <svg viewBox="240 150 630 650" width="28" height="29" aria-hidden="true" focusable="false">
        <polygon points="259.8,168.9 433.8,168.9 433.8,466.1 639.6,309.5 807.9,309.5 644.0,490.8 854.2,712.6 854.2,785.1 651.2,785.1 651.2,690.9 520.8,560.4 383.0,690.9 383.0,785.1 259.8,785.1" fill="currentColor" stroke="currentColor" strokeWidth="12" strokeLinejoin="round" />
        <polygon points="445.4,785.1 445.4,690.9 520.8,628.5 597.6,690.9 597.6,785.1" fill="var(--kinward-gold)" stroke="var(--kinward-gold)" strokeWidth="10" strokeLinejoin="round" />
      </svg>
      Kinward Protection
    </p>
  )
}
