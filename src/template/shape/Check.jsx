import { short } from './book.js'

// P1296 — the commission check behind "Next pay day": a picture of what's coming, made from the same number as the card. It says "expected" on
// its face, because it's what we work out from the policy, not money that's on its way. Read out loud, the card says all of it, so this is quiet.
const POINTS = 'M150 90c6-12 9-9 7-2s4 4 8-4 4 6 8 4 4-9 8-7-1 9 6 5 8-6 14-5'
export default function Check({ to, amount, on }) {
  return (
    <svg className="nw-check" width="248" height="136" viewBox="0 0 248 136" aria-hidden="true">
      <defs>
        <linearGradient id="nw-paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--nl-paper-1)" /><stop offset=".55" stopColor="var(--nl-paper-2)" /><stop offset="1" stopColor="var(--nl-paper-3)" /></linearGradient>
        <pattern id="nw-waves" width="14" height="7" patternUnits="userSpaceOnUse"><path d="M0 3.5Q3.5 0 7 3.5T14 3.5" fill="none" stroke="var(--nl-paper-mark)" strokeOpacity=".16" strokeWidth=".8" /></pattern>
      </defs>
      <g transform="rotate(7 140 60) translate(4 6)">
        <rect x="34" y="4" width="206" height="98" rx="7" fill="var(--nl-paper-back)" transform="rotate(5 140 60)" />
        <rect x="22" y="10" width="210" height="100" rx="7" fill="url(#nw-paper)" /><rect x="22" y="10" width="210" height="100" rx="7" fill="url(#nw-waves)" />
        <g transform="translate(34 21) scale(.055)"><path d="M72 296 C77.3 228.3 45.9 162.9 1.1 113.8 L186 197 L166 218.3 Z" fill="var(--nl-paper-ink)" /><path d="M52 353 C150.6 256.8 210 129 255.3 1 C255 77.8 250.8 154.5 247.2 231.2 L290.4 252.3 Z" fill="var(--nl-paper-mark)" /></g>
        <g fill="var(--nl-paper-ink)"><text x="56" y="34" fontSize="9.5" fontWeight="600">Commission, expected</text><text x="58" y="60" fontSize="10" fontWeight="500">{to}</text><text x="169" y="60.5" fontSize="9.5" fontWeight="500" className="is-mono">{amount}</text></g>
        <g fill="var(--nl-paper-ink-2)"><text x="222" y="33" textAnchor="end" fontSize="7" className="is-mono">{short(on)}</text><text x="34" y="60" fontSize="7.5">Pay to</text></g>
        <path d="M56 64H158M146 95H216" stroke="var(--nl-paper-line)" strokeWidth=".7" /><rect x="164" y="48" width="56" height="18" rx="3" fill="none" stroke="var(--nl-paper-line)" strokeWidth=".7" />
        <path d={POINTS} fill="none" stroke="var(--nl-paper-sign)" strokeWidth="1.2" strokeLinecap="round" />
      </g>
    </svg>
  )
}
