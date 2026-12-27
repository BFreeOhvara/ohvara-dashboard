import { Link } from 'react-router-dom'
import { useApp } from './m/AppKit'
import { paths } from './paths'

// P1274 — no working hours saved: any time from 8 AM to 8 PM their time can be booked, and this line says why and
// where to set them (Book a call and Follow up). onGo closes the pop-up it sits in; the phone app opens its own screen.
export function NoHours({ onGo }) {
  const app = useApp()
  return (
    <small className="fx-nohours" data-no-hours>
      You haven{'’'}t set your working hours, so any time from 8 AM to 8 PM their time is open.{' '}
      {app
        ? <button type="button" className="fx-nohours-a" onClick={() => { onGo?.(); app.open(`${paths.settings()}?set=calls`) }}>Set your hours</button>
        : <Link className="fx-nohours-a" to={`${paths.settings()}?tab=calls`} onClick={() => onGo?.()}>Set your hours</Link>}
    </small>
  )
}
