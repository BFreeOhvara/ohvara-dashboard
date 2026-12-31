// P1224 — Athena's mark: an owl's face in two strokes and a beak. Original drawing, one colour (currentColor).
// P1298: the sample's new look (html[data-look='new']) has the whole bird, 24 px or more. Everybody's portal keeps this face until that look goes live.
const Whole = ({ size }) => (
  <svg className="is-owl" width={Math.max(24, size)} height={Math.max(24, size)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.6 2.9c1.9.1 3.4.7 4.6 1.7a9.6 9.6 0 0 1 5.6 0c1.2-1 2.7-1.6 4.6-1.7-.5 1.3-.6 2.3-.3 3.6.3 1.1.4 2.3.4 3.6v3.4a7.5 7.5 0 0 1-15 0v-3.4c0-1.3.1-2.5.4-3.6.3-1.3.2-2.3-.3-3.6z" />
    <circle cx="8.7" cy="9.3" r="2.5" /><circle cx="15.3" cy="9.3" r="2.5" /><circle cx="8.7" cy="9.3" r=".9" fill="currentColor" stroke="none" /><circle cx="15.3" cy="9.3" r=".9" fill="currentColor" stroke="none" />
    <path d="M12 11.2l-.9 1.5.9 1.2.9-1.2z" fill="currentColor" strokeWidth="1" /><path d="M9.6 21v1.2M14.4 21v1.2" /><path d="M4.5 13c2.3.7 3.7 2.7 3.7 5.3M19.5 13c-2.3.7-3.7 2.7-3.7 5.3" />
  </svg>
)
export default function AthenaMark({ size = 20 }) {
  if (globalThis.document?.documentElement.dataset.look === 'new') return <Whole size={size} />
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
