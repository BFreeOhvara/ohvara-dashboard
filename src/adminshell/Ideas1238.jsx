import { useState } from 'react'
import { Bug, ChevronRight, Hammer, MessageCircleQuestionMark, RotateCcw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Chip, Drawer, Empty, Field, Seg, useNote } from '../template/kit'
import { SubPage } from '../template/m/AppKit'
import { useAdmBugs } from './data'
import { ap } from './paths'
import { setSampleIdea, useSampleIdeas } from './ideasSample1238'
import { STATUS, TABS, careWords, inTab, takeOf, wantWords } from '../lib/ideas1238'
import './ideas1238.css'

// P1238 — Brayden's Ideas page: what Team Leaders asked Athena for, strongest first, one line each. Bugs on top. Nothing is
// built, queued or answered without a tap here. Sample ideas only until the database part is approved.
const NONE = { decide: ['Nothing to decide', 'When a Team Leader gives Athena an idea, it lands here.'], build: ['Nothing being built', 'Ideas you tap Build it on wait here.'], done: ['Nothing yet', 'Live ideas and the ones you passed on show here.'] }

export function IdeasView({ phone = false }) {
  const ideas = useSampleIdeas(); const { data: bugs } = useAdmBugs(); const note = useNote()
  const [tab, setTab] = useState('decide'); const [open, setOpen] = useState(null)
  const list = inTab(ideas, tab); const broken = bugs.filter(b => b.status !== 'fixed'); const it = ideas.find(i => i.id === open)
  const act = (p, said) => { setSampleIdea(it.id, p); setOpen(null); note(said) }
  return (
    <div className={`i38${phone ? ' is-phone' : ''}`} data-ideas>
      {broken.length > 0 && <Link to={ap('bugs')} className="i38-bugs"><Bug size={18} aria-hidden="true" /><span><b>{broken.length} {broken.length === 1 ? 'thing is' : 'things are'} broken</b><small>{broken[0].text}</small></span><ChevronRight size={18} aria-hidden="true" /></Link>}
      <Seg label="Show" value={tab} onChange={setTab} options={TABS.map(t => ({ ...t, count: inTab(ideas, t.key).length }))} />
      {!list.length && <Empty title={NONE[tab][0]} sub={NONE[tab][1]} />}
      <ul className="i38-list">{list.map(i => { const t = takeOf(i.take); return (
        <li key={i.id}><button type="button" onClick={() => setOpen(i.id)} data-idea={i.id}>
          <span className="i38-take"><Chip tone={t.tone}>{t.label}</Chip></span>
          <span className="i38-t"><b>{i.title}</b><small>{[i.from, i.team, wantWords(i)].filter(Boolean).join(' · ')}</small></span>
          <span className="i38-when">{i.status === 'new' ? i.at : i.status === 'queued' ? `Prompt ${i.prompt}` : STATUS[i.status].admin}</span>
          <ChevronRight size={18} aria-hidden="true" />
        </button></li>) })}</ul>
      <Idea key={open} i={it} onClose={() => setOpen(null)} act={act} />
    </div>
  )
}

function Idea({ i, onClose, act }) {
  const [form, setForm] = useState(null); const [text, setText] = useState('')
  if (!i) return null
  const t = takeOf(i.take); const first = i.from.split(' ')[0]; const mine = STATUS[i.status].tab === 'decide'
  const start = (k, v) => { setForm(k); setText(v) }
  const go = () => (form === 'no' ? act({ status: 'not_now', no: text.trim() }, `${first} will see your answer`) : act({ status: 'asked', question: text.trim() }, `Athena will ask ${first}`))
  const footer = form
    ? <><button type="button" className="tp-primary fx-accent" disabled={!text.trim()} onClick={go}>{form === 'no' ? 'Send the answer' : `Ask ${first}`}</button><button type="button" className="tp-btn ov-ghost" onClick={() => setForm(null)}>Back</button></>
    : mine ? <><button type="button" className="tp-primary fx-accent" onClick={() => act({ status: 'approved' }, 'Ready for Raven to write up')} data-build><Hammer size={16} aria-hidden="true" />Build it</button>
      <button type="button" className="tp-btn ov-ghost" onClick={() => start('ask', '')}><MessageCircleQuestionMark size={16} aria-hidden="true" />Ask more</button>
      <button type="button" className="tp-btn ov-ghost" onClick={() => start('no', `Thanks, ${first}. We’re not doing this one right now. `)}>Not now</button></>
      : i.status === 'approved' || i.status === 'not_now' ? <button type="button" className="tp-btn ov-ghost" onClick={() => act({ status: 'new' }, 'Back in To decide')}><RotateCcw size={16} aria-hidden="true" />Back to To decide</button> : null
  return (
    <Drawer open onClose={onClose} title={i.title} sub={`${i.from}, ${i.team} · ${i.at}`} footer={footer}>
      {form ? (
        <Field label={form === 'no' ? `What ${first} will read` : 'Your question'} hint={form === 'no' ? 'It shows in their notifications.' : `Athena asks ${first}, then brings the answer back here.`}>
          <textarea className="tp-input i38-text" rows={5} maxLength={600} value={text} onChange={e => setText(e.target.value)} autoFocus /></Field>
      ) : (
        <div className="i38-read">
          <section className="i38-say"><Chip tone={t.tone}>{t.label}</Chip><p>{i.reason}</p>{i.sentAnyway && <small>{first} chose to send it anyway.</small>}</section>
          {i.question && <p className="i38-care">You asked: “{i.question}” Waiting on {first}.</p>}
          {i.no && <p className="i38-care">You answered: “{i.no}”</p>}
          <blockquote>“{i.said}”</blockquote>
          <dl>{[['They want', i.what], ['Why', i.why], ['Who it helps', i.helps], ['Today', i.today], ['Simplest version', i.small], ['It touches', i.touches], ['What could go wrong', i.risks]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {careWords(i.care) && <p className="i38-care">{careWords(i.care)}</p>}
          {i.also.map(a => <p key={a.name} className="i38-also"><b>{a.name} wants this too</b>“{a.why}”</p>)}
          {i.asked.length > 0 && <details><summary>What Athena asked</summary>{i.asked.map(([q, a]) => <p key={q}><b>{q}</b>{a}</p>)}</details>}
        </div>
      )}
    </Drawer>
  )
}

export const IdeasPage = () => <div className="tp-page adm-work"><section className="fx-tile fx-panel" aria-label="Ideas"><IdeasView /></section></div>
export const AIdeasAdm = () => <SubPage big title="Ideas" line="What Team Leaders asked for"><IdeasView phone /></SubPage>
