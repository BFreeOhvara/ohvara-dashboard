import { useEffect } from 'react'
import { Radio, Timer, PowerOff, Power } from 'lucide-react'
import { Switch, useNote } from './kit'
import { useLiveSwitch, OFF_CHOICES, switchLine, backOnWords } from './liveSwitch'
import { useSampleSettings } from './data'
import { useExit } from './motion'
import './live1126.css'

// P1126 — the live-transfer switch's panel: "Taking live transfers: On / Off", what that means, and the quick ways to
// turn it off. Shared by the desktop rail (a menu beside the button) and the phone (a sheet). Turning it off with
// nothing picked = until they turn it back on.
export function LiveSwitchPanel({ onDone }) {
  const sw = useLiveSwitch()
  const note = useNote()
  const { data: settings } = useSampleSettings()
  const tz = settings?.timeZone
  const set = async (on, minutes = null, words) => {
    const err = await sw.set(on, minutes)
    if (err) note.bad(err); else note(words)
    if (!err) onDone?.()
  }
  return (
    <div className="lt-panel" data-live={sw.on ? 'on' : 'off'}>
      <div className="lt-head">
        <span className={`lt-ic${sw.on ? ' is-on' : ''}`} aria-hidden="true"><Radio size={18} /></span>
        <span className="tp-grow"><b>Taking live transfers</b><small>{sw.on ? 'On' : 'Off'}{!sw.on && sw.offUntil ? ` · ${backOnWords(sw.offUntil, tz)}` : ''}</small></span>
        <Switch on={sw.on} label="Taking live transfers" onChange={v => set(v, null, v ? 'Live transfers on. They ring your phone' : 'Live transfers off. We book callers instead')} />
      </div>
      <p className="lt-line">{switchLine(sw, tz)}</p>
      {sw.error && <p className="lt-line is-warn" role="status">{sw.error}</p>}
      {sw.on
        ? <div className="lt-opts" role="group" aria-label="Turn off for a while">
          {OFF_CHOICES.map(c => (
            <button key={c.key} type="button" className="lt-opt" onClick={() => set(false, c.minutes, c.minutes ? `${c.label}. We book callers meanwhile` : 'Live transfers off until you turn them back on')}>
              {c.minutes ? <Timer size={16} aria-hidden="true" /> : <PowerOff size={16} aria-hidden="true" />}<span>{c.label}</span>
            </button>
          ))}
        </div>
        : <button type="button" className="tp-primary fx-accent lt-on" onClick={() => set(true, null, 'Live transfers on. They ring your phone')}><Power size={16} aria-hidden="true" />Turn back on now</button>}
    </div>
  )
}

// The desktop rail's menu (opens beside the button, like the + menu).
export function LiveSwitchMenu({ open, onClose, at }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  const [shown, leaving] = useExit(open, 200)
  if (!shown) return null
  return (
    <div className={`tp fx-layer fx-menu-layer${leaving ? ' is-leaving' : ''}`} role="presentation">
      <button type="button" className="fx-scrim is-clear tp-bare" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <section className="fx-menu fx-cmenu lt-menu" role="dialog" aria-label="Live transfers" style={at || undefined}>
        <LiveSwitchPanel onDone={onClose} />
      </section>
    </div>
  )
}
