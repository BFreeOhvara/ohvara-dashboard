import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardCheck, Phone } from 'lucide-react'
import { DeedstoneCallButton } from '../DeedstoneCall'
import { ResultRibbon } from '../ResultRibbon'
import { resultsFor } from '../agentView'
import { clockNow } from '../leadLifecycle'
import { usePhone } from '../m/phone'
import { Av, Tag } from './bits'
import { colorOf } from './tones.js'
import { Btn } from './ui'

// P1293 — one person, one line, the same on Overview, Leads and Clients: who, what about them, when, and one quiet action. The whole line
// opens them.
export function Row({ to, onOpen, name, tone, line, chip = null, when = null, open = `Open ${name}`, className = '', below = null, at = null, children, ...rest }) {
  return (
    <li className={`nw-row ${className}`} ref={at} {...rest}>
      {to ? <Link to={to} className="nw-cover" aria-label={open} /> : onOpen && <button type="button" className="nw-cover tp-bare" aria-label={open} onClick={onOpen} />}
      <Av name={name} color={tone} />
      <span className="nw-row-t"><b>{name}{chip && <Tag color={chip[0]}>{chip[1]}</Tag>}</b>{(line || when) && <small>{when && <i className="nw-in-when">{when}{line ? ' · ' : ''}</i>}{line}</small>}</span>
      <span className="nw-row-e">{when && <span className="nw-when">{when}</span>}{children}</span>
      {below}
    </li>
  )
}
// Somebody calling right now: the little wave and the word.
export const Wave = ({ big = false }) => <span className={`nw-wave${big ? ' is-big' : ''}`} aria-hidden="true">{(big ? [12, 22, 30, 18, 26, 14, 28, 20, 10, 24, 16] : [4, 8, 13, 7, 11, 14, 6, 10, 4]).map((h, i) => <i key={i} style={{ '--h': `${h}px`, '--i': i }} />)}</span>
export const Ringing = ({ word = 'ringing' }) => <span className="nw-ring"><Wave />{word}</span>
export const Group = ({ title, n = null, children, aside = null, ...rest }) => (
  <section className="nw-group" aria-label={title} {...rest}><h3 className="nw-kick">{title}{n != null && <b>{n}</b>}{aside}</h3><ul className="nw-rows">{children}</ul></section>
)

// Something to do that isn't a person: a picture, what it is, one line, and one button that says what it does.
export function Thing({ to, onClick, icon: Icon, tone = 'gray', title, line, go, blue = false, ...rest }) {
  return (
    <li className="nw-row is-ask" {...rest}>
      {to ? <Link to={to} className="nw-cover" aria-label={title} /> : <button type="button" className="nw-cover tp-bare" aria-label={title} onClick={onClick} />}
      <span className={`tp-av nl-${colorOf(tone)}`} aria-hidden="true"><Icon size={19} /></span><span className="nw-row-t"><b>{title}</b>{line && <small>{line}</small>}</span>
      <span className="nw-row-e"><Btn to={to} onClick={onClick} blue={blue}>{go}</Btn></span>
    </li>
  )
}
// The same, but its answers open under the row. start = it's open when the page comes up.
export function Opens({ icon: Icon, name = null, tone = 'gray', title, line, go, blue = false, start = false, children, ...rest }) {
  const [on, setOn] = useState(start), flip = () => setOn(x => !x)
  return (
    <li className={`nw-row nw-opens${on ? ' is-on' : ''}`} {...rest}>
      <button type="button" className="nw-cover tp-bare" aria-label={title} aria-expanded={on} onClick={flip} />
      {name ? <Av name={name} color={tone} /> : <span className={`tp-av nl-${colorOf(tone)}`} aria-hidden="true"><Icon size={19} /></span>}<span className="nw-row-t"><b>{title}</b>{line && <small>{line}</small>}</span>
      <span className="nw-row-e"><Btn blue={blue && !on} aria-expanded={on} onClick={flip}>{on ? 'Close' : go}</Btn></span>
      {on && <div className="nw-under-row">{children}</div>}
    </li>
  )
}

// A call that's over. On a phone the answers are right there, so it's one tap. On a computer it's one button: pointing at it (or a click) puts the
// answers next to it on the same line, so it's one click too, and nothing covers the next person.
export function Asking({ r, w, blue = false, line = r.line }) {
  const phone = usePhone(), keys = resultsFor(r.lead, clockNow()), [on, setOn] = useState(false), timer = useRef(0), row = useRef(null)
  const soon = (is, ms) => { clearTimeout(timer.current); timer.current = setTimeout(() => setOn(is), ms) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (!on) return undefined
    const away = e => { if (!row.current?.contains(e.target)) setOn(false) }, esc = e => { if (e.key === 'Escape') setOn(false) }
    window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc) }
  }, [on])
  const answers = keys.length > 0 && <ResultRibbon items={keys} label={`How did it go with ${r.name}?`} onPick={k => { setOn(false); w.mark(r.lead, k) }} className="nw-how" />
  const person = { to: `/leads/${r.id}`, name: r.name, tone: 'result', line, 'data-kind': 'result' }
  if (phone) return <Row {...person} className={answers ? 'is-asking' : ''} below={answers} />
  const click = () => { if (!answers) { w.mark(r.lead); return } clearTimeout(timer.current); setOn(true); setTimeout(() => row.current?.querySelector('.rb-seg')?.focus(), 0) }
  return (
    <Row {...person} at={row} className={on ? 'is-picking' : ''} onPointerEnter={() => on && clearTimeout(timer.current)} onPointerLeave={e => e.pointerType === 'mouse' && soon(false, 240)}>
      {on && answers}
      <Btn blue={blue} icon={ClipboardCheck} aria-expanded={answers ? on : undefined} onPointerEnter={e => e.pointerType === 'mouse' && answers && soon(true, 140)} onClick={click} data-mark>Mark result</Btn>
    </Row>
  )
}

// Call: rings their own cell, then the person (DeedstoneCall). icon = just the phone, for people who aren't waiting on them right now.
export function CallBtn({ target, name, lead = null, onSaved = null, onCall, blue = false, icon = false, label = 'Call', className = '' }) {
  return (
    <DeedstoneCallButton target={target} lead={lead} onSaved={onSaved} onCall={onCall} stop label={`Call ${name}`} className={`${blue ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} nw-b${icon ? ' is-icon' : ''} ${className}`}>
      <Phone size={16} aria-hidden="true" />{!icon && label}
    </DeedstoneCallButton>
  )
}
