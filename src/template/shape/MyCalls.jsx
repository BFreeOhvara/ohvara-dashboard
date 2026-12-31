import { Link } from 'react-router-dom'
import { CALLS } from './agency.js'

// P1296 — calls taken and left today, one line on Overview. Today's calls one by one and the last 14 days are on Call log.
export default function MyCalls() {
  return <li className="nw-row nw-callrow"><Link to="/calls" className="nw-cover" aria-label="Your calls today, on Call log" data-week="calls" /><span className="nw-row-t">Calls today</span><b>{CALLS.taken} taken, {CALLS.left} left</b></li>
}
