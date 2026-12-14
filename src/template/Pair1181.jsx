import './pair1181.css'

// P1181 (Brayden, Dec 14) — two buttons side by side are the same size, portal-wide (every role): the wider one sets
// the width, both share one height and the same type weight. Wrap the pair in <Pair>; `block` fills the row (phone),
// `sm` keeps small buttons small.
export function Pair({ children, className = '', block = false, sm = false }) {
  return <span className={`tp-pair${block ? ' is-block' : ''}${sm ? ' is-sm' : ''}${className ? ` ${className}` : ''}`} data-pair>{children}</span>
}
