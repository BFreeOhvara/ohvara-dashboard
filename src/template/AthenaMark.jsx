// P1224 — Athena's mark: an owl's face in two strokes and a beak. Original drawing, one colour (currentColor).
// P1298: the sample's new look (html[data-look='new']) has the whole bird, one solid shape with two eyes (P1299), 24 px or more. Everybody's portal keeps this face until that look goes live.
const Whole = ({ size }) => (
  <svg className="is-owl" width={Math.max(24, size)} height={Math.max(24, size)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M4.2 1.8c2.3.2 4.2 1 5.6 2.3a10 10 0 0 1 4.4 0c1.4-1.3 3.3-2.1 5.6-2.3-.5 1.5-.5 2.8-.2 4.2.3 1.2.4 2.3.4 3.5v4.7a8 8 0 0 1-16 0V9.5c0-1.2.1-2.3.4-3.5.3-1.4.3-2.7-.2-4.2zM8.5 6.9a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2zm7 0a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2z" />
    <circle cx="8.8" cy="10" r="1.25" /><circle cx="15.2" cy="10" r="1.25" />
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
