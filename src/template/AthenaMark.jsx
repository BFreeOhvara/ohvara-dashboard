// P1224 — Athena's mark: an owl's face in two strokes and a beak. Original drawing, one colour (currentColor).
export default function AthenaMark({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 3.8c1.9.3 3.5 1 4.8 2.1a10.6 10.6 0 0 1 6.4 0c1.3-1.1 2.9-1.8 4.8-2.1v8.7a8 8 0 0 1-16 0z" />
      <path d="M4.3 9.2c3.2-1.5 5.9-.6 7.7 2.5 1.8-3.1 4.5-4 7.7-2.5" />
      <circle cx="8.3" cy="12.6" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="15.7" cy="12.6" r="1.35" fill="currentColor" stroke="none" />
      <path d="M12 14.2v2" strokeWidth="2.1" />
    </svg>
  )
}
