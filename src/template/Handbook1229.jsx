import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, Pencil, Plus } from 'lucide-react'
import { Chip, Drawer, Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { shortDate } from '../lib/tracker1223.js'
import './handbook1229.css'

// P1229 — what Athena knows about a team's agency. Admins: the switch, changes waiting for an OK, what she couldn't answer (with
// "Add the answer") and every part, with who may hear it. Leaders: one change at a time, on the Agents page.
const EMPTY = { title: '', body: '', topic: '', leaders: true }
const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

export function HandbookDrawer({ open, api, onClose, onMoved }) {
  const note = useNote()
  const [all, setAll] = useState(null), [err, setErr] = useState(false), [team, setTeam] = useState(null), [busy, setBusy] = useState(false), [edit, setEdit] = useState(null), [find, setFind] = useState(''), [topic, setTopic] = useState(null)
  const load = useCallback(() => api.home().then(d => { setAll(d); setErr(false) }, () => setErr(true)), [api])
  useEffect(() => { if (open) load() }, [open, load])
  const d = all?.find(t => t.team === team) || all?.find(t => t.on) || all?.[0]
  const go = async (f, said) => { setBusy(true); try { const r = await f(); if (Array.isArray(r)) setAll(r); else await load(); note(said); onMoved?.(); return true } catch (e) { note.bad(e.message); return false } finally { setBusy(false) } }
  const close = () => { setEdit(null); setFind(''); setTopic(null); onClose() }
  const words = find.trim().toLowerCase(); const hit = d?.sections.filter(s => !words || `${s.title} ${s.body}`.toLowerCase().includes(words)) || []; const topics = [...new Set(hit.map(s => s.topic))]
  const ask = q => setEdit({ ...EMPTY, title: q.question.slice(0, 120), question: q.id, asked: q.question })
  const save = async e => { e.preventDefault(); const { id, was, question, title, body, leaders } = edit; if (await go(() => api.save(d.team, { id, was, question, title, body, leaders, topic: edit.topic || 'Other' }), question ? 'Saved. She knows it now' : 'Saved')) setEdit(null) }

  return (
    <Drawer open={open} onClose={close} title="What Athena knows" sub={d ? (d.on ? `${d.sections.length} parts about ${d.agency}` : 'Off') : ''}>
      {err && !all ? <PageError part onRetry={load} /> : !d ? <LogoWait h={200} onRetry={load} /> : edit ? (
        <form className="t23-p h29-edit" onSubmit={save} data-handbook-edit>
          {edit.asked && <p className="t23-src">Someone asked: “{edit.asked}”</p>}
          <Field label="Title"><input className="tp-input" value={edit.title} maxLength={120} onChange={e => setEdit(x => ({ ...x, title: e.target.value }))} aria-label="Title" /></Field>
          <Field label="What she should know"><textarea className="tp-input" rows={9} value={edit.body} maxLength={4000} onChange={e => setEdit(x => ({ ...x, body: e.target.value }))} aria-label="What she should know" /></Field>
          <Field label="Topic"><input className="tp-input" list="h29-topics" value={edit.topic} maxLength={60} placeholder="Other" onChange={e => setEdit(x => ({ ...x, topic: e.target.value }))} aria-label="Topic" /></Field>
          <datalist id="h29-topics">{[...new Set(d.sections.map(s => s.topic))].map(t => <option key={t} value={t} />)}</datalist>
          <div className="t23-rule"><span className="tp-grow"><b>Leaders only</b><small>An agent who asks is told their leader can go over it.</small></span><Switch on={edit.leaders} onChange={leaders => setEdit(x => ({ ...x, leaders }))} label="Leaders only" /></div>
          {edit.id && <p className="t23-src">{[edit.source, edit.checked && `last checked ${shortDate(edit.checked)}`, edit.by && `changed by ${edit.by}`].filter(Boolean).join(' · ')}</p>}
          <div className="e37-acts"><button type="submit" className="tp-primary fx-accent" disabled={busy || edit.title.trim().length < 3 || edit.body.trim().length < 3}>Save</button><button type="button" className="tp-btn ov-ghost" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      ) : <div className="t23-p e37 h29" data-handbook-admin={d.team}>
        {all.length > 1 && <Select label="Team" value={d.team} search={false} onChange={t => { setTeam(t); setTopic(null) }} options={all.map(t => ({ value: t.team, label: t.name }))} />}
        <div className="t23-rule"><span className="tp-grow"><b>Athena answers questions about {d.agency || 'their agency'}</b><small>{d.sections.length ? 'Only this team hears it. Everyone else is told to ask their upline.' : 'Nothing is saved for this team yet, so she’d have no answers.'}</small></span>
          <Switch on={d.on} onChange={v => !busy && go(() => api.set(d.team, v), v ? 'On' : 'Off')} label="Athena answers questions about their agency" /></div>

        {d.waiting.length > 0 && <section className="t23-sec" aria-labelledby="h29-w"><h3 id="h29-w">Changed in {d.agency}’s documents</h3>{d.waiting.slice(0, 20).map(c => <Change key={c.id} c={c} busy={busy} onAnswer={yes => go(() => api.answer(c.id, yes), yes ? 'Saved. She’ll say the new one' : 'Skipped. Nothing changed')} />)}</section>}

        {d.set && <section className="t23-sec" aria-labelledby="h29-q"><h3 id="h29-q">What she couldn’t answer</h3>
          {!d.questions.length ? <p className="t23-src">Nothing yet. A question she has no answer to shows up here.</p> : <ul className="t23-imp" data-handbook-questions>{d.questions.map(q => <li key={q.id}><span className="tp-grow"><b>{q.question}</b><small>Asked {times(q.times)}{q.people.length ? ` by ${q.people.join(', ')}` : ''}{q.thumbs > 0 ? '. Marked as a bad answer' : ''}</small></span>
            <span className="h29-two"><button type="button" className="fx-pillbtn" disabled={busy} onClick={() => ask(q)} data-handbook-answer>Add the answer</button><button type="button" className="fx-pillbtn" disabled={busy} onClick={() => go(() => api.drop(q.id), 'Taken off the list')}>Drop</button></span></li>)}</ul>}</section>}

        {d.set && <section className="t23-sec" aria-labelledby="h29-p"><h3 id="h29-p">Everything she knows</h3>
          <div className="h29-top"><input className="tp-input" type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Find a word" aria-label="Find a word" /><button type="button" className="tp-btn ov-ghost" onClick={() => setEdit(EMPTY)}><Plus size={15} aria-hidden="true" />Add</button></div>
          {!hit.length && <p className="t23-src">{words ? 'Nothing has that word.' : 'Nothing here yet.'}</p>}
          {topics.map(t => { const l = hit.filter(s => s.topic === t), on = !!words || topic === t; return <div key={t}><button type="button" className="t23-fold" aria-expanded={on} onClick={() => setTopic(on ? null : t)}>{t} ({l.length})<ChevronDown size={14} aria-hidden="true" /></button>
            {on && <ul className="t23-imp">{l.map(s => <li key={s.id}><span className="tp-grow"><b>{s.title}</b><small className="h29-body">{s.body}</small></span><span className="h29-two">{s.leaders && <Chip tone="mute">Leaders only</Chip>}<button type="button" className="fx-pillbtn" aria-label={`Change ${s.title}`} onClick={() => setEdit({ ...s, was: s.body })}><Pencil size={13} aria-hidden="true" />Change</button></span></li>)}</ul>}</div> })}
        </section>}
      </div>}
    </Drawer>
  )
}
function Change({ c, busy, onAnswer }) {
  return (
    <div className="t44-card h29-change" data-handbook-change={c.id}>
      <p><b>{c.title}</b><small>From “{c.doc}”{c.updated ? `, updated ${c.updated}` : ''}{c.leaders ? '. Leaders only' : ''}</small></p>
      <dl>{c.was && <div><dt>She says now</dt><dd>{c.was}</dd></div>}<div><dt>{c.was ? 'She’d say' : 'New'}</dt><dd>{c.body}</dd></div></dl>
      <div className="t44-two"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => onAnswer(true)} data-handbook-save>Save</button><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onAnswer(false)}>Skip</button></div>
    </div>
  )
}
// Leaders: their agency changed a document. One card at a time; nothing at all when nothing waits.
export function HandbookAsk({ api }) {
  const note = useNote(); const [l, setL] = useState(null), [busy, setBusy] = useState(false)
  useEffect(() => { let on = true; api?.mine().then(x => on && setL(x), () => {}); return () => { on = false } }, [api])
  if (!l?.length) return null
  const answer = async yes => { setBusy(true); try { setL((await api.answer(l[0].id, yes)).waiting); note(yes ? 'Saved. Athena says the new one now' : 'Skipped. Nothing changed') } catch (e) { note.bad(e.message); api.mine().then(setL, () => {}) } finally { setBusy(false) } }
  return <div className="h29-ask" data-handbook-ask={l.length}><p className="t23-src">Something changed at your agency. Is this right?{l.length > 1 ? ` ${l.length} to check.` : ''}</p><Change c={l[0]} busy={busy} onAnswer={answer} /></div>
}
