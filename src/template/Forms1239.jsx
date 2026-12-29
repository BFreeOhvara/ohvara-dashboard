import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Copy, ExternalLink, KeyRound, RotateCcw, Send } from 'lucide-react'
import { Chip, Drawer, Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { firstName, liveSessions } from '../lib/path1234.js'
import { shortDate } from '../lib/tracker1223.js'
import { whenWord } from '../lib/door1237.js'
import { FORMS, OKS, WHY, factKey, formsOf, nameOf, needsLeader, valueWord } from '../lib/forms1239.js'
import { formsText } from '../lib/formsText1239.js'
import './eterna1237.css'
import './forms1239.css'

// P1239 — the leader's side of the forms: look at what the bot filled in and send it, answer what only a leader knows, or do one by hand.
// Admins: the switch, the bot's key and which forms may go by themselves.
const SAY = { sent: ['green', 'Sent'], done: ['green', 'Done'], check: ['warn', 'Check it'], hand: ['warn', 'By hand'], bot: ['blue', 'With the bot'], ready: ['blue', 'Next for the bot'], wait: ['mute', 'Waiting'], ask: ['mute', 'Needs their yes'], you: ['mute', 'They do it'] }
const lead = s => (s.state === 'check' || s.state === 'hand' ? 0 : s.state === 'wait' && s.asks.length && !s.missing.some(m => !m.k) ? 1 : 2)

// On the Agents page: who needs a look, one tap to each.
export function FormsNeed({ people, rules, onOpen }) {
  const [all, setAll] = useState(false), list = needsLeader(people, rules), shown = all ? list : list.slice(0, 3)
  if (!list.length) return null
  return <section className="t44-card f39-need" aria-label="Forms that need you" data-forms-need={list.length}><b>{list.length === 1 ? 'One form needs you' : `${list.length} forms need you`}</b>
    <ul>{shown.map(x => <li key={x.id + x.key}><button type="button" onClick={() => onOpen(x.id)} data-need-form={`${x.key}:${x.kind}`}><span><b>{x.name}</b><small>{x.form.short || x.form.name} · {{ check: 'filled in, look it over', hand: 'needs you to do it', ask: 'a few questions only you can answer' }[x.kind]}</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>)}</ul>
    {list.length > 3 && <button type="button" className="t23-fold" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}</section>
}

export function PersonForms({ p, rules, forms, api, real, reload, change }) {
  const note = useNote(), list = formsOf(p, rules), first = firstName(p.name)
  const want = [...list].sort((a, b) => lead(a) - lead(b))[0], [pick, setPick] = useState(undefined), [busy, setBusy] = useState(false)
  const open = pick === undefined ? (want && lead(want) < 2 ? want.key : null) : pick
  const go = async (key, what, x, said) => {
    if (busy) return false
    setBusy(true)
    try { await api.forms.do(p.id, key, what, x); if (what === 'send' || what === 'facts') api.forms.wake?.()?.catch?.(() => {}); if (said) note(said); return true } catch (e) { note.bad(e.message); return false } finally { await reload?.(); setBusy(false) }
  }
  const act = { go, busy, real, tick: tk => change({ done: tk }, 'Done'), pic: api.forms.pic }
  const asked = list.filter(s => s.state === 'ask' && !s.no).length
  return <section className="t23-sec f39" aria-labelledby="f39-h" data-person-forms={p.id}><h3 id="f39-h">Forms</h3>
    {forms?.practice && <p className="f39-practice"><b>Practice team.</b> The bot uses practice pages, so nobody real gets these.</p>}
    {asked > 0 && <p className="t23-src">{p.agreed_at ? `${first} hasn’t said yes to ${asked === 1 ? 'one of these' : `${asked} of these`} yet. It’s in their portal, under My info.` : `${first} hasn’t shared their info yet. We ask about the forms right after.`}</p>}
    <ul className="f39-forms">{list.map(s => <li key={s.key} data-form={s.key} data-state={s.state}>
      <button type="button" className="f39-row" aria-expanded={open === s.key} onClick={() => setPick(open === s.key ? null : s.key)}><span><b>{s.form.short || s.form.name}</b><small>{line(s, first)}</small></span><Chip tone={s.no ? 'mute' : SAY[s.state][0]}>{s.no ? 'They do it' : SAY[s.state][1]}</Chip><ChevronDown size={15} aria-hidden="true" /></button>
      {open === s.key && <div className="f39-in"><One key={`${s.state}${s.job?.hash || ''}`} s={s} p={p} first={first} act={act} seen={forms?.seen} /></div>}
    </li>)}</ul></section>
}
const line = (s, first) => {
  if (s.state === 'sent') return `${s.job.how === 'hand' ? 'Sent by hand' : s.job.by ? `${firstName(s.job.by)} checked it` : 'Went by itself'}, ${shortDate(s.at)}`
  if (s.state === 'done') return s.at ? `Ticked ${shortDate(s.at)}` : 'Already done'
  if (s.no) return `${first} said they’ll send it`
  if (s.state === 'ask') return s.again ? 'It asks for something new, so they’re asked again' : `Goes to ${s.form.to}`
  if (s.state === 'you') return s.form.why
  if (s.state === 'check') return 'Filled in and stopped before the button'
  if (s.state === 'hand') return !s.job ? s.form.by : s.job.unsure ? 'Look at this before anyone sends it' : 'The bot stopped, so it’s yours'
  if (s.state === 'wait') return s.missing.length ? `Needs: ${s.missing.map(m => m.text.charAt(0).toLowerCase() + m.text.slice(1)).join(', ')}` : `${s.asks.length} ${s.asks.length === 1 ? 'question' : 'questions'} for you`
  return s.job?.status === 'send' ? 'You sent it. The bot presses the button next' : 'Everything it needs is here'
}
function One({ s, p, first, act, seen }) {
  const { go, busy } = act, [sure, setSure] = useState(false), f = s.form, tz = p.tz || undefined
  const [week, setWeek] = useState('')
  if (s.state === 'sent') return <><p>{s.job.practice ? 'It went to the practice page.' : `${f.to} has it.`} {s.job.how === 'bot' && 'The page that says so is in their files.'}</p>
    {sure ? <div className="t44-two"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => go(s.key, 'again', { sure: true }, 'It goes again when it’s ready')} data-again-yes>Yes, send it again</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(false)}>Back</button></div>
      : <button type="button" className="t23-fold" onClick={() => setSure(true)} data-again>{f.to} says they never got it</button>}</>
  if (s.state === 'done') return <p>Somebody ticked this one, so the bot leaves it alone. To send it from here, undo it in their steps.</p>
  if (s.state === 'ask') return s.no ? <p>{first} wants to send this one. They can change that in their portal, under My info.</p> : <p><b>What’s in it:</b> {f.what}. Only {first} can say yes to it.</p>
  if (s.state === 'you') return <><p>{f.why}. {first} does this one.</p><a href={f.link} target="_blank" rel="noopener noreferrer">Open the form<ExternalLink size={12} aria-hidden="true" /></a></>
  if (s.state === 'ready' || s.state === 'bot') return <><p>{seen ? `The bot last looked ${whenWord(seen)}. It checks four times a day, and right after you tap Send.` : 'The bot hasn’t connected yet. An admin sets it up in Team settings.'}</p><Rows list={s.answers} />
    {['fill', 'filling', 'send'].includes(s.job?.status) && <button type="button" className="t23-fold" disabled={busy} onClick={() => go(s.key, 'mine', {}, 'It’s yours. The bot leaves it alone')} data-mine>I’ll do this one myself</button>}</>
  if (s.state === 'check') return <><Picture job={s.job} pic={act.pic} /><Rows list={s.answers} />
    <div className="t44-two"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => go(s.key, 'send', { hash: s.job.hash }, `The bot sends it next. ${first} sees it once it’s in`)} data-send-form><Send size={15} aria-hidden="true" />{s.job.practice ? 'Send the practice form' : `Send it to ${f.to}`}</button>
      <button type="button" className="f39-alt" disabled={busy} onClick={() => go(s.key, 'mine', { wrong: true }, 'Stopped. Nothing was sent')} data-wrong>Something’s wrong</button></div></>
  if (s.state === 'wait') return <>{s.missing.length > 0 && <ul className="f39-miss">{s.missing.map(m => <li key={m.text}><span>{m.text}</span><small>{m.who === 'you' ? first : 'You'}</small></li>)}</ul>}
    {s.asks.length > 0 && <Questions key={s.asks.map(a => a.k + a.saw).join()} s={s} first={first} busy={busy} onSave={x => go(s.key, 'facts', x, 'Saved')} />}
    {s.missing.filter(m => m.k).map(m => <button key={m.k} type="button" className="t23-fold" disabled={busy} onClick={() => go(s.key, 'facts', { [factKey(s.key, m.k)]: null }, 'Asking again')} data-redo={m.k}><RotateCcw size={13} aria-hidden="true" />You said no before. Answer it again</button>)}</>
  // by hand
  const unsure = s.job?.unsure, own = !s.job, weeks = s.key === 'orientation' ? liveSessions('orientation', undefined, tz, 4, first) : null
  const mark = () => (own ? act.tick(f.tk) : go(s.key, 'sent', weeks ? { when: week } : {}, 'Saved'))
  return <>{s.job && <p className={unsure ? 'f39-stop' : ''} role={unsure ? 'alert' : undefined}>{WHY[s.job.why] || 'The bot stopped.'}{s.job.off?.length > 0 && ` It didn’t take: ${s.job.off.join(', ')}.`}</p>}
    <a className="tp-btn ov-ghost f39-open" href={f.open || f.link} target="_blank" rel="noopener noreferrer">Open the form<ExternalLink size={14} aria-hidden="true" /></a>
    <Rows list={s.answers} copy />
    {weeks && <Select label="Which week they start" placeholder="Which week do they start?" value={week} search={false} options={weeks} onChange={setWeek} />}
    <div className="t44-two"><button type="button" className="tp-primary fx-accent" disabled={busy || (weeks && !week)} onClick={mark} data-sent-by-hand>{unsure ? `${f.to} has it` : 'I sent it'}</button>
      {s.job && (sure || !unsure ? <button type="button" className="f39-alt" disabled={busy} onClick={() => go(s.key, 'again', { sure: unsure }, 'The bot tries again from the start')} data-bot-again>{unsure ? 'Yes, have the bot send it' : 'Have the bot try again'}</button>
        : <button type="button" className="f39-alt" onClick={() => setSure(true)} data-not-there>{f.to} doesn’t have it</button>)}</div></>
}
function Rows({ list, copy }) {
  const note = useNote(), [open, setOpen] = useState(!!copy)
  const put = async a => { try { await navigator.clipboard.writeText(valueWord(a)); note('Copied') } catch { note.bad('Couldn’t copy. Try again.') } }
  if (!list?.length) return null
  return <div className="c34">{!copy && <button type="button" className="t23-fold" aria-expanded={open} onClick={() => setOpen(!open)} data-answers>What it says<ChevronDown size={14} aria-hidden="true" /></button>}
    {open && <ul className="c34-copy" data-form-answers>{list.map(a => <li key={a.k}><span><small>{a.label}</small><b className={a.value ? '' : 'is-blank'}>{a.value ? valueWord(a) : 'You fill this in'}</b></span>
      {copy && a.value && a.how !== 'file' && a.value !== 'today' && <button type="button" onClick={() => put(a)} aria-label={`Copy ${a.label}`}><Copy size={16} aria-hidden="true" /></button>}</li>)}</ul>}</div>
}
function Picture({ job, pic }) {
  const [url, setUrl] = useState(null), [bad, setBad] = useState(!job.pic)
  const load = useCallback(() => { setBad(false); pic(job.id).then(setUrl, () => setBad(true)) }, [job.id, pic])
  useEffect(() => { if (!job.pic) return undefined; const t = setTimeout(load, 0); return () => clearTimeout(t) }, [job.pic, load])
  if (!job.pic) return <p className="t23-src" data-no-picture>The bot didn’t send a picture, so read the answers below.</p>
  if (bad) return <p className="t23-src">The picture didn’t load. <button type="button" className="t23-fold" onClick={load}>Try again</button></p>
  return url ? <a className="f39-pic" href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="The form, filled in" onError={() => setBad(true)} data-form-picture /></a> : <div className="f39-pic is-wait"><LogoWait h={160} /></div>
}
// Nothing is picked for them: every line is their own tap.
function Questions({ s, first, busy, onSave }) {
  const [v, setV] = useState({}), n = Object.keys(v).length, own = s.key === 'upline'
  return <form className="f39-qs" onSubmit={e => { e.preventDefault(); if (n) onSave(Object.fromEntries(s.asks.filter(a => v[a.k]).map(a => [factKey(s.key, a.k), { v: v[a.k], saw: a.saw }]))) }}>
    <p>{own ? `This form is your word to ${s.form.to}, so every line needs you.` : 'Only you can answer this.'}</p>
    {s.asks.map(a => <fieldset key={a.k} data-ask={a.k}><legend>{a.q}</legend><small>{a.saw}{a.old && ` · You said ${a.old.v} before, and this changed since`}</small>
      <div className="f39-pick" role="radiogroup" aria-label={a.q}>{a.options.map(o => <button key={o} type="button" role="radio" aria-checked={v[a.k] === o} onClick={() => setV(x => ({ ...x, [a.k]: o }))}>{a.options.length === 1 ? 'Yes, that’s right' : o}</button>)}</div></fieldset>)}
    {s.key === 'upline' && s.asks.some(a => a.k === 'details') && <small className="t23-src">Something off in {first}’s details? Fix it in their portal first.</small>}
    <button type="submit" className="tp-primary fx-accent" disabled={busy || !n} data-save-answers>{n === s.asks.length || !n ? 'Save' : `Save ${n} of ${s.asks.length}`}</button></form>
}

// ── Admin ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export function FormsDrawer({ open, api, onClose }) {
  const note = useNote(), [all, setAll] = useState(null), [err, setErr] = useState(false), [team, setTeam] = useState(null), [busy, setBusy] = useState(false), [key, setKey] = useState(null), [sure, setSure] = useState(null), [more, setMore] = useState(false), [hook, setHook] = useState({ url: '', key: '' })
  const load = useCallback(() => api.home().then(d => { setAll(d); setErr(false) }, () => setErr(true)), [api])
  useEffect(() => { if (open) load() }, [open, load])
  const close = () => { setKey(null); setSure(null); setMore(false); setHook({ url: '', key: '' }); onClose() }
  const d = all?.find(t => t.team === team) || all?.find(t => t.on) || all?.[0]
  const go = async (f, said) => { setBusy(true); try { const r = await f(); if (Array.isArray(r)) setAll(r); if (said) note(said); return r } catch (e) { note.bad(e.message); load(); return null } finally { setBusy(false); setSure(null) } }
  const copy = (t, said) => navigator.clipboard?.writeText(t).then(() => note(said), () => note.bad('Copy didn’t work. Select the text instead.'))
  const newKey = async () => { const r = await go(() => api.keyNew(d.team)); if (r?.key) { setKey(r.key); load() } }
  return <Drawer open={open} onClose={close} title="Forms that fill themselves" sub={d ? (d.on ? (d.seen ? `The bot last looked ${whenWord(d.seen)}` : 'On. The bot hasn’t connected yet') : 'Off') : ''}>
    {err && !all ? <PageError part onRetry={load} /> : !d ? <LogoWait h={200} onRetry={load} /> : <div className="t23-p e37 f39" data-forms-admin={d.team}>
      {all.length > 1 && <Select label="Team" value={d.team} search={false} onChange={t => { setTeam(t); setKey(null) }} options={all.map(t => ({ value: t.team, label: t.name }))} />}
      <p className="f39-practice" data-where={d.practice ? 'practice' : 'real'}>{d.practice ? <><b>Practice team.</b> The bot only gets practice pages, so nothing reaches Eterna.</> : <><b>Real forms.</b> What the bot sends for this team goes to Eterna.</>}</p>
      <div className="t23-rule"><span className="tp-grow"><b>Fill in new agents’ forms</b><small>Each agent says yes first. A leader looks at every form before it goes.</small></span>
        <Switch on={d.on} onChange={v => !busy && (v && !d.practice && sure !== 'on' ? setSure('on') : go(() => api.set(d.team, v), v ? 'On' : 'Off'))} label="Fill in new agents’ forms" /></div>
      {sure === 'on' && <div className="t44-card"><p><b>Turn on the real forms for {d.name}?</b><small>Their agents get asked, and leaders can send real forms to Eterna.</small></p><div className="t44-two"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => go(() => api.set(d.team, true), 'On')} data-forms-real-on>Yes, turn it on</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(null)}>Not yet</button></div></div>}
      {d.on && <section className="t23-sec" aria-labelledby="f39-auto"><h3 id="f39-auto">Which ones go by themselves</h3><p className="t23-src">A form can go without a leader after {OKS} clean ones in a row. Any trouble turns that off again.</p>
        {FORMS.filter(f => f.who === 'bot').map(f => { const n = d.clean[f.key] || 0; return <div key={f.key} className="t23-rule" data-auto={f.key}><span className="tp-grow"><b>{f.short || nameOf(f.key)}</b><small>{f.ownWord ? 'A leader always checks this one. It’s their own word.' : d.auto[f.key] ? `Goes by itself. ${n} clean in a row` : n >= OKS ? `${n} clean in a row. It’s ready` : `${n} of ${OKS} clean in a row`}</small></span>
          {!f.ownWord && (n >= OKS || d.auto[f.key]) && <Switch on={!!d.auto[f.key]} onChange={v => !busy && go(() => api.auto(d.team, f.key, v), v ? 'It goes by itself now' : 'A leader checks each one again')} label={`${nameOf(f.key)} goes by itself`} />}</div> })}</section>}
      <section className="t23-sec" aria-labelledby="f39-key"><h3 id="f39-key">The bot’s key</h3>
        {key ? <div className="e37-key" data-forms-key><code className="tm-mono">{key}</code><button type="button" className="tp-primary fx-accent" onClick={() => copy(key, 'Key copied')}><Copy size={15} aria-hidden="true" />Copy</button><small>You see this once. In Grok, save it as a secret named OHVARA_FORMS_KEY. Never paste it in the chat.</small></div>
          : <p className="t23-src">{d.key ? `Ends in ${d.key.ends}, made ${shortDate(d.key.at)}. It only gets one form at a time.` : 'No key yet, so no bot can connect.'}</p>}
        <div className="e37-acts">{sure === 'key' ? <><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={newKey}>Yes, new key</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(null)}>Keep this one</button></>
          : <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => (d.key ? setSure('key') : newKey())} data-forms-newkey><KeyRound size={15} aria-hidden="true" />{d.key ? 'Make a new key' : 'Make a key'}</button>}
          <button type="button" className="tp-btn ov-ghost" onClick={() => copy(formsText(), 'Instructions copied. Paste them in Grok')} data-forms-text><Copy size={15} aria-hidden="true" />Copy the bot’s instructions</button>
          {d.key && sure !== 'key' && <button type="button" className="t23-fold" disabled={busy} onClick={() => { setKey(null); go(() => api.keyOff(d.team), 'The key is off') }} data-forms-keyoff>Turn the key off</button>}</div>
        {sure === 'key' && <p className="t23-src">The old key stops working right away.</p>}</section>
      <section className="t23-sec"><button type="button" className="t23-fold" aria-expanded={more} onClick={() => setMore(!more)}>{d.hook ? 'The bot wakes up when a leader taps Send' : 'Wake the bot when a leader taps Send'}<ChevronDown size={14} aria-hidden="true" /></button>
        {more && <form className="e37-hook" onSubmit={async e => { e.preventDefault(); if (await go(() => api.hook(d.team, hook.url, hook.key), 'Saved')) setHook({ url: '', key: '' }) }}><p className="t23-src">Without this, it sends at its next run. In Grok, add a webhook to the bot’s routine, then open the routine and copy both.</p>
          <Field label="POST to"><input className="tp-input" type="url" autoComplete="off" value={hook.url} onChange={e => setHook(h => ({ ...h, url: e.target.value }))} aria-label="POST to" /></Field><Field label="Key"><input className="tp-input" type="password" autoComplete="off" value={hook.key} onChange={e => setHook(h => ({ ...h, key: e.target.value }))} aria-label="Webhook key" /></Field>
          <button type="submit" className="tp-primary fx-accent" disabled={busy || !hook.url.trim() || !hook.key.trim()}>Save</button></form>}</section>
    </div>}</Drawer>
}
