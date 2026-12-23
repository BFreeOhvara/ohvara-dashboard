// P1235 PICTURES ONLY: Athena for every agent, layout B without the question card. Scripted (athenaScenes1235.js).
import { useLayoutEffect, useRef } from 'react'
import { ArrowUp, Check, ChevronRight, ListTodo, Mic, Settings, X, Keyboard } from 'lucide-react'
import { createPortal } from 'react-dom'
import AthenaMark from './AthenaMark'
import { sceneNow, showOwl } from './athenaScenes1235'
import './athena1235.css'

export const Owl35 = ({ className = '', size = 22 }) => (showOwl() ? <button type="button" className={className} aria-label="Athena" data-owl><AthenaMark size={size} /></button> : null)

function Card({ c }) {
  if (c.kind === 'done') return <p className="a35-done"><Check size={16} aria-hidden="true" /><span><b>{c.who}:</b> {c.what}</span><button type="button">Undo</button></p>
  if (c.kind === 'which') return <ul className="a35-list">{c.rows.map(([a, b]) => <li key={a}><button type="button"><span><b>{a}</b><small>{b}</small></span><ChevronRight size={17} aria-hidden="true" /></button></li>)}</ul>
  if (c.kind === 'go') return <ul className="a35-list">{c.rows.map(a => <li key={a}><button type="button"><span><b>{a}</b></span><ChevronRight size={17} aria-hidden="true" /></button></li>)}</ul>
  return (
    <section className="a35-show" aria-label={c.title}>
      <h3>{c.title}</h3>
      {c.words && <blockquote>{c.words}</blockquote>}
      <dl>{c.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="a35-go"><button type="button" className="is-yes">{c.yes}</button><button type="button">{c.no || 'Change'}</button></div>
    </section>
  )
}

export default function Athena1235() {
  const s = sceneNow()
  const end = useRef(null)
  useLayoutEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [])
  if (!s) return null
  const { chat } = s
  return createPortal(
    <div className="tp a35-layer">
      <section className={`tp-sheet ov-card a35${s.talk ? ' is-talk' : ''}`} role="dialog" aria-label="Athena">
        <header><div className="tp-grow"><h2>Athena</h2><small>{s.sees ? `Looking at ${s.sees}` : 'Your assistant'}</small></div>
          <button type="button" aria-label="To-dos"><ListTodo size={20} /></button><button type="button" aria-label="Settings"><Settings size={20} /></button><button type="button" className="is-x" aria-label="Close"><X size={18} /></button></header>
        {s.talk ? (
          <div className="a35-talk"><span className="a35-owl"><i /><i /><AthenaMark size={64} /></span><b>Listening</b>
            <p className="is-you">{chat[0].you}</p><p>{chat[1].her}</p></div>
        ) : (
          <ol className="a35-log">{chat.map((m, i) => (m.you
            ? <li key={i} className="is-you"><p>{m.you}</p></li>
            : <li key={i}><span className="a35-face"><AthenaMark size={18} /></span><div><p>{m.her}</p>{m.card && <Card c={m.card} />}</div></li>))}<li ref={end} className="a35-end" /></ol>
        )}
        {s.talk
          ? <footer className="is-talk"><button type="button" className="a35-side"><Keyboard size={18} aria-hidden="true" />Type</button><button type="button" className="a35-stop"><X size={20} aria-hidden="true" />Stop</button></footer>
          : <footer><span className="a35-box">Tell Athena or ask</span><button type="button" className="a35-mic" aria-label="Talk"><Mic size={20} /></button><button type="button" className="a35-send" aria-label="Send"><ArrowUp size={20} /></button></footer>}
      </section>
    </div>, document.body)
}
