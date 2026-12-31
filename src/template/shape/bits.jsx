import { initials } from '../kit'
import { SupportAvatar } from '../../components/ui/SupportAvatar'
import { isSupportPerson } from '../avatarHue'

import { colorOf } from './tones.js'

// P1296 — somebody's circle, a label and a dot, in the color that says where they stand (tones.js).
export const Av = ({ name, color = 'gray', className = '' }) => (isSupportPerson(name) ? <SupportAvatar className="tp-av" /> : <span className={`tp-av nl-${colorOf(color)} ${className}`} aria-hidden="true">{initials(name)}</span>)
export const Tag = ({ color = 'gray', children }) => <span className={`tp-chip nl-${colorOf(color)}`}>{children}</span>
export const Dot = ({ color }) => <i className={`nw-d nl-${colorOf(color)}`} aria-hidden="true" />
// The last 12 months of a policy: green went through, red didn't, empty hasn't come up yet. book.js last12.
export function Months({ list, className = '' }) {
  const no = list.filter(x => x === 'missed').length, yes = list.length - no
  return <span className={`nw-12 ${className}`} role="img" aria-label={list.length ? `Last ${list.length} payments: ${yes} went through${no ? `, ${no} didn’t` : ''}` : 'No payments yet'}>{Array.from({ length: 12 }, (_, i) => <i key={i} className={list[i] ? `is-${list[i]}` : ''} />)}</span>
}
