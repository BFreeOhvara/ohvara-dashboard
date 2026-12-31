import { minOf } from '../hoursModel'
import { KINDS, hueOf } from './kinds.js'

// Key is the small line under the calendar that says which color is which (kinds.js), only for what's on it.
export function Key({ events }) {
  const on = Object.keys(KINDS).filter(k => events.some(e => e.box.k === k))
  return on.length > 0 && <ul className="nw-key" aria-label="What the colors say">{on.map(k => <li key={k} data-key={k}><i className={`nk-${hueOf(k)}`} aria-hidden="true" />{KINDS[k][1]}</li>)}</ul>
}
// A day's calls, one filled bubble each, in the order they come.
export function Calls({ list, onPick }) {
  return <ul className="nw-calls">{[...list].sort((a, b) => minOf(a.time) - minOf(b.time)).map(e => (
    <li key={e.id}><button type="button" className={`nw-callb nk-${e.box.color}${e.box.faint ? ' is-over' : ''}`} aria-label={`${e.time}, ${e.who}, ${e.label}${e.box.faint && e.box.word ? `, ${e.box.word}` : ''}${e.box.mark ? ', say how it went' : ''}`} onClick={() => onPick(e)}>
      <span><b>{e.who}</b><small>{[e.label, e.box.faint && !e.box.recruit && e.box.word].filter(Boolean).join(', ')}</small></span><span className="nw-callb-t">{e.time}{e.there && <small>{e.there}</small>}</span>
    </button></li>))}</ul>
}
