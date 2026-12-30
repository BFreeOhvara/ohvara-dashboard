import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, Copy, KeyRound, RefreshCw, RotateCcw } from 'lucide-react'
import { Chip, Drawer, Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { KINDS, OKS, whenWord } from '../lib/door1237.js'
import { botText } from '../lib/doorText1237.js'
import { shortDate } from '../lib/tracker1223.js'
import './eterna1237.css'

// P1237 — Eterna updates itself. Admins: the switch, the bot's key, what each run would change (Save / Skip / Undo) and who isn't
// on the Tracker. Leaders: "Is this one of yours?" and each person's calls. An agent: their own calls, on the Team page.
const ST = { waiting: ['warn', 'Waiting for you'], odd: ['rose', 'Looks wrong'], saved: ['green', 'Saved'], undone: ['mute', 'Undone'], skipped: ['mute', 'Skipped'] }
const people = (n, kind) => `${n} ${kind === 'policies' ? (n === 1 ? 'policy' : 'policies') : n === 1 ? 'person' : 'people'}`

export function EternaDrawer({ open, api, onClose, onMoved }) {
  const note = useNote()
  const [all, setAll] = useState(null), [err, setErr] = useState(false), [team, setTeam] = useState(null)
  const [busy, setBusy] = useState(false), [key, setKey] = useState(null), [more, setMore] = useState(null), [sure, setSure] = useState(null), [hook, setHook] = useState({ url: '', key: '' })
  const load = useCallback(() => api.home().then(d => { setAll(d); setErr(false) }, () => setErr(true)), [api])
  useEffect(() => { if (open) load() }, [open, load])
  const close = () => { setKey(null); setSure(null); setMore(null); setHook({ url: '', key: '' }); onClose() }
  const d = all?.find(t => t.team === team) || all?.find(t => t.on) || all?.[0]
  const go = async (f, said, moved = false) => {
    setBusy(true)
    try { const r = await f(); if (Array.isArray(r)) setAll(r); if (said) note(typeof said === 'function' ? said(r) : said); if (moved) onMoved?.(); return r } catch (e) { note.bad(e.message); load(); return null } finally { setBusy(false); setSure(null) }
  }
  const copy = (t, said) => navigator.clipboard?.writeText(t).then(() => note(said), () => note.bad('Copy didn’t work. Select the text instead.'))
  const newKey = async () => { const r = await go(() => api.keyNew(d.team)); if (r?.key) { setKey(r.key); load() } }
  const fold = k => setMore(m => (m === k ? null : k))
  const seen = d ? Object.entries(d.last || {}).sort((a, b) => b[1].localeCompare(a[1]))[0] : null
  const ask = d?.runs.filter(r => ['waiting', 'odd'].includes(r.status)) || [], past = d?.runs.filter(r => !['waiting', 'odd'].includes(r.status)) || []

  return (
    <Drawer open={open} onClose={close} title="Eterna updates" sub={d ? (d.on ? (seen ? `Last one ${whenWord(seen[1])}` : 'On. Nothing has come in yet') : 'Off') : ''}>
      {err && !all ? <PageError part onRetry={load} /> : !d ? <LogoWait h={200} onRetry={load} /> : <div className="t23-p e37" data-eterna-admin={d.team}>
        {all.length > 1 && <Select label="Team" value={d.team} search={false} onChange={t => { setTeam(t); setKey(null); setMore(null) }} options={all.map(t => ({ value: t.team, label: t.name }))} />}
        {d.stopped && <p className="e37-stop" role="alert">{d.stopped}{d.chat && <> <a href={d.chat} target="_blank" rel="noopener noreferrer">Open the bot in Grok</a></>}</p>}
        <div className="t23-rule"><span className="tp-grow"><b>Let Eterna update the Agents page</b><small>The bot only reads Eterna. The first {OKS} updates of each kind wait for you, then it saves by itself. Everybody Eterna has comes in quietly: no email, no text, no alert.</small></span>
          <Switch on={d.on} onChange={v => !busy && go(() => api.set(d.team, v), v ? 'On' : 'Off')} label="Let Eterna update the Agents page" /></div>
        {d.on && <div className="t23-rule" data-eterna-saving={d.saving ? 'on' : 'off'}><span className="tp-grow"><b>Policies that need saving</b><small>Agents see their pending, missed and lapsed policies, then their leader does. Clients come in as a first name and one letter. After you change this, copy the bot’s instructions again.</small></span>
          <Switch on={!!d.saving} onChange={v => !busy && go(() => api.saving(d.team, v), v ? 'On' : 'Off')} label="Policies that need saving" /></div>}
        {d.on && <div className="t23-rule" data-eterna-retention={d.retention ? 'on' : 'off'}><span className="tp-grow"><b>Retention</b><small>Leaders get a Retention tab on Team, and agents see their own numbers. It needs Policies that need saving. After you change this, copy the bot’s instructions again.</small></span>
          <Switch on={!!d.retention} onChange={v => !busy && go(() => api.retention(d.team, v), v ? 'On' : 'Off')} label="Retention" /></div>}
        {d.on && d.retention && ask.some(r => ['policies', 'calls'].includes(r.kind)) && <p className="t23-src" data-eterna-next>Retention is waiting for {ask.length === 1 ? 'the update' : 'the updates'} below. Save and the numbers show.</p>}

        {ask.map(r => <Run key={r.id} r={r} busy={busy} more={more === r.id} onMore={() => fold(r.id)} sure={sure === r.id} left={OKS - (d.oks[r.kind] || 0)}
          onSave={() => (r.status === 'odd' && sure !== r.id ? setSure(r.id) : go(() => api.answer(r.id, true), `${KINDS[r.kind]} saved`, true))} onSkip={() => go(() => api.answer(r.id, false), 'Skipped. Nothing changed')} />)}
        {d.on && !ask.length && seen && <p className="t23-src">Nothing is waiting for you.</p>}
        {d.on && d.hook && <div><button type="button" className="tp-btn ov-ghost" disabled={busy || d.left < 1} onClick={() => go(async () => { await api.refresh(d.team); return api.home() }, 'The bot is on its way. Give it a few minutes')} data-eterna-refresh><RefreshCw size={15} aria-hidden="true" />Refresh from Eterna</button>
          <p className="t23-src">{d.left < 1 ? 'That’s 3 today. It comes by itself three times on a weekday, once on a weekend day.' : `${d.left} left today.`}</p></div>}

        <section className="t23-sec" aria-labelledby="e37-key"><h3 id="e37-key">The bot’s key</h3>
          {key ? <div className="e37-key" data-eterna-key><code className="tm-mono">{key}</code>
            <button type="button" className="tp-primary fx-accent" onClick={() => copy(key, 'Key copied')}><Copy size={15} aria-hidden="true" />Copy</button>
            <small>You see this once. In Grok, save it as a secret named OHVARA_DOOR_KEY. Never paste it in the chat.</small></div>
            : <p className="t23-src">{d.key ? `Ends in ${d.key.ends}, made ${shortDate(d.key.at)}. It can only drop off updates.` : 'No key yet, so nothing can come in.'}</p>}
          <div className="e37-acts">
            {sure === 'key' ? <><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={newKey}>Yes, new key</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(null)}>Keep this one</button></>
              : <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => (d.key ? setSure('key') : newKey())} data-eterna-newkey><KeyRound size={15} aria-hidden="true" />{d.key ? 'Make a new key' : 'Make a key'}</button>}
            <button type="button" className="tp-btn ov-ghost" onClick={() => copy(botText(undefined, { policies: !!d.saving, documents: !!d.documents, pay: !!d.pay?.on, payments: !!d.pay?.real }), 'Instructions copied. Paste them in Grok')} data-eterna-text><Copy size={15} aria-hidden="true" />Copy the bot’s instructions</button>
          </div>
          {sure === 'key' && <p className="t23-src">The old key stops working right away.</p>}
        </section>

        {past.length > 0 && <Fold label={`Earlier updates (${past.length})`} open={more === 'past'} onToggle={() => fold('past')}>
          <ul className="t23-imp">{past.map(r => <li key={r.id} data-run={r.status}><span className="tp-grow"><b>{KINDS[r.kind]}, {whenWord(r.at)}</b><small>{r.n ? `${people(r.n, r.kind)} changed` : r.status === 'saved' ? r.undo ? 'Only Pay changed' : 'Nothing new' : `${r.got} rows`}{r.notes.map(n => ` · ${n}`).join('')}</small></span>
            <Chip tone={ST[r.status][0]}>{ST[r.status][1]}</Chip>
            {r.undo && (sure === r.id ? <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => go(async () => { const x = await api.undo(r.id); setAll(x.teams); return x }, x => (x.kept ? `Undone. ${people(x.kept, r.kind)} changed since, so that stayed` : 'Undone'), true)}>Yes, undo</button>
              : <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => setSure(r.id)} data-eterna-undo><RotateCcw size={13} aria-hidden="true" />Undo</button>)}</li>)}</ul></Fold>}
        {d.others.length > 0 && <Fold label={`Not on the Agents page (${d.others.length})`} open={more === 'others'} onToggle={() => fold('others')}>
          <p className="t23-src">Eterna marked them Invalid, only has calls for them, or a leader wasn’t sure who it is. Everybody else it has is on the Agents page.</p>
          <ul className="t23-small" data-eterna-others>{d.others.map(o => <li key={`${o.name}${o.npn}`}><span className="tp-grow">{o.name}</span><small>{o.status || (o.npn ? `NPN ${o.npn}` : '')}</small></li>)}</ul></Fold>}
        <Fold label={`Refresh button ${d.hook ? 'is set up' : 'needs the bot’s webhook'}`} open={more === 'hook'} onToggle={() => fold('hook')}>
          <form className="e37-hook" onSubmit={async e => { e.preventDefault(); if (await go(() => api.hook(d.team, hook.url, hook.key), 'Saved')) setHook({ url: '', key: '' }) }}>
            <p className="t23-src">In Grok, ask the bot to add a webhook to its routine, then open the routine and copy both.</p>
            <Field label="POST to"><input className="tp-input" type="url" autoComplete="off" value={hook.url} onChange={e => setHook(h => ({ ...h, url: e.target.value }))} aria-label="POST to" /></Field>
            <Field label="Key"><input className="tp-input" type="password" autoComplete="off" value={hook.key} onChange={e => setHook(h => ({ ...h, key: e.target.value }))} aria-label="Webhook key" /></Field>
            <button type="submit" className="tp-primary fx-accent" disabled={busy || !hook.url.trim() || !hook.key.trim()}>Save</button>
          </form></Fold>
      </div>}
    </Drawer>
  )
}
function Run({ r, busy, more, onMore, sure, left, onSave, onSkip }) {
  const rows = r.items || [], shown = more ? rows : rows.slice(0, 5)
  return (
    <section className={`t44-card e37-run is-${r.status}`} data-eterna-run={r.status}>
      <p><b>{r.status === 'odd' ? 'This one looks wrong' : `${KINDS[r.kind]}: ${people(r.n, r.kind)} would change`}</b><small>{r.odd || `From Eterna ${whenWord(r.at)}.${left > 0 ? ` ${left === 1 ? 'This is the last one you check' : `${left} more to check`}, then it saves by itself.` : ''}`}</small></p>
      {r.notes.length > 0 && <small className="t23-src">{r.notes.join('. ')}.</small>}
      {shown.length > 0 && <ul className="t23-imp">{shown.map((x, i) => <li key={i}><span className="tp-grow"><b>{x.name}</b><small>{x.words.join(' · ')}</small></span></li>)}</ul>}
      {rows.length > 5 && <button type="button" className="t23-fold" aria-expanded={more} onClick={onMore}>{more ? 'Show fewer' : `Show all ${rows.length}`}</button>}
      <div className="t44-two">{r.n > 0 && <button type="button" className={r.status === 'odd' ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} disabled={busy} onClick={onSave} data-eterna-save>{r.status !== 'odd' ? 'Save' : sure ? 'Yes, save it' : 'Save it anyway'}</button>}
        <button type="button" className={r.status === 'odd' ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} disabled={busy} onClick={onSkip} data-eterna-skip>{r.status === 'odd' ? 'Skip it' : 'Skip'}</button></div>
    </section>
  )
}
const Fold = ({ label, open, onToggle, children }) => <section className="t23-sec"><button type="button" className="t23-fold" aria-expanded={open} onClick={onToggle}>{label}<ChevronDown size={14} aria-hidden="true" /></button>{open && children}</section>

// Leaders: a name in Eterna that could be somebody they have. One card at a time. P1289: "Someone else" gets their own row, from Eterna. a.which =
// two people here have that very name in Eterna, so it asks which of them, and "Not sure" leaves it out.
export function EternaAsk({ asks, busy, onAnswer }) {
  const a = asks?.[0]
  if (!a) return null
  const left = asks.length > 1 ? `${asks.length} names to check. ` : '', own = !a.which && a.options.find(o => o.typed)
  return (
    <div className="t44-card e37-ask" data-eterna-ask={a.id} data-which={a.which ? '' : undefined}>
      <p><b>{a.which ? `Two people are called “${a.name}” in Eterna. Which one is it?` : `Eterna has “${a.name}”. Is that one of yours?`}</b>
        <small>{left}{a.which ? `Eterna’s ${a.pages?.length === 1 && a.pages[0] === 'calls' ? 'calls' : 'policies'} only have the name. We’ll remember it, and it counts after Eterna’s next read.` : `${own ? `${own.name} typed that license number, and nobody has checked it yet. Say yes only if you know it’s them. ` : ''}We’ll remember it. If you say yes, their numbers and policies count after Eterna’s next read. If it’s someone else, they get their own row.`}</small></p>
      <div className="e37-acts">{a.options.map(o => <button key={o.id} type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onAnswer(a, o)}>{a.which ? o.name : `It’s ${o.name}`}{(a.which || a.options.some(x => x !== o && x.name === o.name)) && o.end ? `, license ending ${o.end}` : ''}{o.left ? ' (left the team)' : ''}</button>)}
        <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onAnswer(a, null)} data-eterna-nobody>{a.which ? 'Not sure, leave it out' : 'Someone else'}</button></div>
    </div>
  )
}

// One person's calls, as Eterna counts them. c = door_calls_json. you = the agent looking at their own.
const change = (a, b) => (a == null || b?.calls == null || b.days < 6 ? null : a === b.calls ? 'same as the week before' : `${Math.abs(a - b.calls)} ${a > b.calls ? 'more' : 'fewer'} than the week before`)
export function EternaCalls({ c, goal = 15, at, head = 'Calls from Eterna', id = 'e37-calls' }) {
  if (!c) return null
  const w = c.week?.calls, wk = c.week?.days || 0, top = Math.max(1, ...(c.days || []).map(d => d.calls || 0)), bars = (c.days || []).filter(d => d.calls != null)
  return (
    <section className="t23-sec" aria-labelledby={id} data-eterna-calls><h3 id={id}>{head}</h3>
      <dl className="t23-kpis">
        <div><dt>{wk >= 6 ? 'Last 7 days' : wk ? `Last ${wk} ${wk === 1 ? 'day' : 'days'}` : 'This month'}</dt><dd className="tm-mono">{w ?? c.month?.calls ?? '—'}</dd><small>{change(w, c.before) || (w != null ? `${c.month?.calls ?? '—'} this month` : 'calls taken')}</small></div>
        <div><dt>Close rate</dt><dd className="tm-mono">{c.close != null ? `${c.close}%` : '—'}</dd><small>Goal {goal}%</small></div>
        <div><dt>AP per call</dt><dd className="tp-money">{c.ap_call != null ? `$${Math.round(c.ap_call).toLocaleString('en-US')}` : '—'}</dd><small>This month</small></div>
        <div><dt>Hours on</dt><dd className="tm-mono">{c.hours ?? '—'}</dd><small>a week</small></div>
      </dl>
      {bars.length > 1 && <ol className="e37-bars" aria-label="Calls by day">{bars.map(d => <li key={d.day} aria-label={`${shortDate(d.day)}: ${d.calls} calls${d.reset ? ', month reset' : ''}`} title={`${shortDate(d.day)}: ${d.calls}`}><i style={{ height: `${Math.max(4, Math.round((d.calls / top) * 100))}%` }} /></li>)}</ol>}
      <p className="t23-src">{c.now?.calls != null && <>{c.now.calls} {c.now.calls === 1 ? 'call' : 'calls'} since the update before{c.now.reset ? ', month reset' : ''}. </>}{c.m3 != null && `${c.m3}% of policies still active at 3 months. `}Eterna, {at ? `updated ${whenWord(at)}` : shortDate(c.day)}.</p>
    </section>
  )
}
// The agent's own, on their Team page. Nothing at all until Eterna has sent something about them.
export function MyEternaCalls({ load }) {
  const [c, setC] = useState(null), on = useRef(true)
  useEffect(() => { on.current = true; load?.().then(x => on.current && setC(x || null), () => {}); return () => { on.current = false } }, [load])
  return c ? <section className="fx-tile t59-sec e37-mine"><EternaCalls c={c} goal={c.goal} at={c.at} head="Your calls" id="e37-mine" /></section> : null
}
