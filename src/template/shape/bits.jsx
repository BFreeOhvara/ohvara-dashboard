import { initials } from '../kit'
import { SupportAvatar } from '../../components/ui/SupportAvatar'
import { isSupportPerson } from '../avatarHue'

import { colorOf } from './tones.js'

// P1296 — somebody's circle, a label and a dot, in the color that says where they stand (tones.js).
export const Av = ({ name, color = 'gray', className = '' }) => (isSupportPerson(name) ? <SupportAvatar className="tp-av" /> : <span className={`tp-av nl-${colorOf(color)} ${className}`} aria-hidden="true">{initials(name)}</span>)
export const Tag = ({ color = 'gray', children }) => <span className={`tp-chip nl-${colorOf(color)}`}>{children}</span>
export const Dot = ({ color }) => <i className={`nw-d nl-${colorOf(color)}`} aria-hidden="true" />
