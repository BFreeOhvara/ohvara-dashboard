// Prompt 722 — the Ohvara bird without its box. P1167: the clean smooth mark (src/lib/brandMark.js), not the
// stair-stepped trace; the wing is painted first and its end sits under the big piece, so nothing shows where they meet.
import { MARK_BACK as BACK, MARK_FRONT as FRONT } from '../../lib/brandMark'
// (media/p722-sidebar-header/assets in the vault). viewBox is cropped tight to
// the bird, so the SVG's bottom edge is the bird's lowest point: in a flex row
// with align-items: baseline, text sits on that line.

// back = the rear wing, front = the front wing. Dark: white + teal; light: navy + white.
export function OhvaraMark({ height = 40, back = '#FFFFFF', front = '#00BFA6', style, className }) {
  return (
    <svg role="img" aria-label="Ohvara" viewBox="0 0 291.4 354" className={className}
      style={{ height, width: 'auto', display: 'block', flexShrink: 0, ...style }}>
      <path d={BACK} style={{ fill: back }} />
      <path d={FRONT} style={{ fill: front }} />
    </svg>
  )
}
