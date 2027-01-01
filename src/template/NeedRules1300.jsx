import { useEffect, useRef, useState } from 'react'
import { Drawer, Field } from './kit'
import { PICK_STATES, emptyNeeds, needBad, needList, needsAll } from '../lib/need1300.js'
import './turns1300.css'

// P1300 (Brayden, Dec 31) — "What new people need": what every new person asks their leader, filled in once. Each box shows on the step where it's
// needed; an empty one says "Ask Marcus" there, and is marked here. The course link and the states were under Status rules before.
const PARTS = [['The course', ['course_link', 'course_login']], ['Their groups', ['discord', 'whatsapp', 'vtr_name', 'vtr_link']], ['Daily training', ['training_time', 'training_link']], ['Practice calls', ['practice', 'practice_link', 'signoff_link']], ['Headshot', ['headshot']]]

export function NeedRules({ open, at = null, rules, busy, onClose, onSave }) {
  const start = needsAll(rules), [v, setV] = useState(() => ({ ...start })), [s, setS] = useState(() => ({ states: rules.states, states_now: rules.states_now, states_later: rules.states_later })), box = useRef(null)
  const empty = new Set(emptyNeeds(rules).map(n => n.key)), list = needList(rules)
  useEffect(() => { if (open && at) { const e = box.current?.querySelector(`[data-need-box="${at}"]`); e?.scrollIntoView({ block: 'center' }); e?.querySelector('input')?.focus({ preventScroll: true }) } }, [open, at])
  const bad = needBad(v) || (!s.states.length ? 'Pick at least one state.' : s.states_now === '' || s.states_later === '' ? 'Fill in both numbers.' : '')
  const save = () => onSave(Object.fromEntries(Object.entries(v).filter(([k, x]) => x.trim() !== String(start[k] || '').trim()).map(([k, x]) => [k, x.trim()])), Object.fromEntries(Object.entries(s).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(rules[k]))))
  const num = (k, label) => <input className="tp-input tm-mono" inputMode="numeric" aria-label={label} value={s[k]} onChange={e => setS(x => ({ ...x, [k]: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '').slice(0, 2)) }))} />
  return <Drawer open={open} onClose={onClose} title="What new people need" sub="They see it on the step where they need it"
    footer={<><button type="button" className="tp-primary fx-accent" disabled={!!bad || busy} onClick={save} data-need-save>Save</button>{bad && <span className="t23-ask" role="alert">{bad}</span>}</>}>
    <div className="nd13" data-need-rules={empty.size} ref={box}>
      {PARTS.map(([title, keys]) => { const own = list.filter(n => keys.includes(n.key)); return own.length > 0 && <section key={title}><h3>{title}</h3>{own.map(n => <div key={n.key} data-need-box={n.key} className={at === n.key ? 'is-at' : undefined}>
        <Field label={<>{n.label}{empty.has(n.key) && !v[n.key]?.trim() && <em className="nd13-empty">Empty</em>}</>} hint={n.hint}><input className="tp-input" type={n.kind === 'link' ? 'url' : 'text'} placeholder={n.kind === 'link' ? 'https://' : ''} maxLength={n.kind === 'link' ? 308 : 160} autoComplete="off" value={v[n.key] || ''} onChange={e => setV(x => ({ ...x, [n.key]: e.target.value }))} /></Field></div>)}</section> })}
      <section data-need-box="states"><h3>States to start with ({s.states.length})</h3>
        <div className="t23-picks" role="group" aria-label="States to start with">{PICK_STATES.map(x => <button key={x} type="button" aria-pressed={s.states.includes(x)} onClick={() => setS(o => ({ ...o, states: o.states.includes(x) ? o.states.filter(y => y !== x) : [...o.states, x] }))}>{x}</button>)}</div>
        <div className="t23-rule"><span className="tp-grow"><b>How many to start</b><small>Shown on their page</small></span>{num('states_now', 'How many states to start')}</div>
        <div className="t23-rule"><span className="tp-grow"><b>How many within 30 days</b><small>Shown on their page</small></span>{num('states_later', 'How many states within 30 days')}</div></section>
    </div></Drawer>
}
