import { useMemo, useRef, useState } from 'react'
import { Upload, ClipboardPaste, TriangleAlert, CircleCheck, RotateCcw, ShieldCheck, Trash2, Flame, PhoneOff, CalendarClock, Ban, BadgeCheck } from 'lucide-react'
import { OutcomePrompt } from './LeadOutcome'
import { Drawer, Field, Chip, useNote } from './kit'
import { useReactivation, useDataSource, useSampleLeads, useSampleClients } from './data'
import { SAMPLE_DNC } from './reactivation.js'
import {
  parseCsv, looksLikeHeader, guessMapping, mappingMissing, cleanList, listFit, usd0, reactPriceLine, reactPer, limitsLine, CARD_WORDS,
  REACT_FIELDS, REMOVED_ORDER, REMOVED_LABEL, REACT_ATTEST, normalizePhone, listStatusOf, leadTypeLabel, textsWaitLine, waitCardLine, mergeLeadTypes,
} from '../lib/reactivation.js'
import { CallOrCopy } from './CallOrCopy'
import { PhoneInput } from './PhoneInput'
import { StateSelect } from './StateSelect'
import { targetOf } from '../lib/deedstoneCall'
import { isNativeApp } from '../lib/native'
import { NATIVE_BILLING_TEXT } from '../components/native/NativeBillingNote'
import './p891.css'
import './react952.css'

// P952 — Leads → Reactivate old leads. The agent brings a list of their own old leads (a CSV or a paste), says which
// column is which, sees what we take off (bad numbers, duplicates, people already theirs, states they aren't licensed
// in, our do-not-call list), ticks that the list is theirs to call, and starts it. P957: uploading is free. Starting
// checks the card ($1 hold, released; prepaid/gift and cards on another account refused). Our side cleans it again
// (our own do-not-contact list included), then the list starts. P1109: no outside DNC/litigator scrub (Brayden's
// decision), so nothing here says we check national lists. Each booked appointment or live
// call is $15 (P1116), and only once it's paid does the person land on the board tagged Reactivated.
// Lists show as progress cards above the board (ReactivationCards).
// P1100: it's a TEXT campaign now (Ohvara's own texting engine). We text days 0, 1, 3, 7, 14, 21 and stop on any reply.
// An interested reply = a hot lead ("call now", HotLeads below) or one booking link. $15 per appointment or hot lead,
// once per person, any type.
// P1123: the agent picks the list's lead type (one per file, required) and the texts match it. Only types whose texts
// Ohvara has turned on are texted (mortgage protection now); another type uploads and starts, then waits, labelled
// "Texts start once approved".

const FIELD_LABEL = Object.fromEntries(REACT_FIELDS.map(f => [f.key, f.label]))
const OPTIONAL = new Set(['age', 'mortgage', 'lead_date', 'source'])
const WHY = {
  ...CARD_WORDS,
  attest: 'Tick the line about the list first.',
  empty: 'Nobody is left to text in this list.',
  too_many: 'Up to 5,000 people per list. Split it in two.',
}
// Server words first (they carry the card and amounts), our words when there are none.
const why = e => e?.message && !/^(Edge Function|FunctionsHttpError)/.test(e.message) ? e.message : WHY[e?.code] || 'Something went wrong. Nothing was charged.'

function useExisting() {
  const { data: leads = [] } = useSampleLeads()
  const { data: clients = [] } = useSampleClients()
  return useMemo(() => [...leads, ...clients].map(x => normalizePhone(x.rawPhone || x.phone)).filter(Boolean), [leads, clients])
}

// P1126: one = Add a lead (the + menu): one person typed in by hand, same texts, consent and price as a list.
const ONE_MAP = { name: 0, phone: 1, state: 2, age: 3, mortgage: 4 }
const ONE_EMPTY = { name: '', phone: '', state: '', age: '', mortgage: '' }
export function ReactivateDrawer({ open, onClose, one = false }) {
  const rx = useReactivation()
  const source = useDataSource()
  const terms = rx.useTerms()
  const types = rx.useLeadTypes ? rx.useLeadTypes() : mergeLeadTypes(null)
  const existing = useExisting()
  const note = useNote()
  const file = useRef(null)
  const [name, setName] = useState('')
  const [ltype, setLtype] = useState('')
  const [paste, setPaste] = useState('')
  const [read, setRead] = useState(null) // { rows, from, error }
  const [head, setHead] = useState(true)
  const [map, setMap] = useState({})
  const [attest, setAttest] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [draft, setDraft] = useState(null) // the server's count once checked
  const [done, setDone] = useState(null)
  const [person, setPerson] = useState(ONE_EMPTY)
  const typed = one && person.name.trim() && person.phone.trim() && person.state ? person : null
  const oneRead = useMemo(() => (typed ? { rows: [[typed.name.trim(), typed.phone, typed.state, typed.age, typed.mortgage]], from: 'what you typed' } : null), [typed])
  if (one && read !== oneRead && (oneRead || read)) { setRead(oneRead); setHead(false); setMap(ONE_MAP); setDraft(null) }

  const reset = () => { setPerson(ONE_EMPTY); setName(''); setLtype(''); setPaste(''); setRead(null); setHead(true); setMap({}); setAttest(false); setErr(null); setDraft(null); setDone(null); if (file.current) file.current.value = '' }
  const close = () => {
    // A list checked but not started is thrown away, so nothing is left half-made.
    if (draft && !done) rx.discard(draft.list_id).catch(() => {})
    reset(); onClose()
  }
  const take = (text, from) => {
    const rows = parseCsv(text)
    if (!rows.length) { setRead({ rows: [], from, error: 'We couldn’t read any rows. Check it has a header row and one person per line.' }); return }
    const h = looksLikeHeader(rows[0])
    setHead(h)
    setMap(h ? guessMapping(rows[0]) : {})
    setRead({ rows, from })
    setDraft(null); setErr(null)
  }
  const pick = async e => {
    const f = e.target.files?.[0]
    if (!f) return
    if (f.size > 3_000_000) { setRead({ rows: [], error: 'That file is over 3 MB. Split it in two.', from: f.name }); return }
    if (!name) setName(f.name.replace(/\.(csv|txt)$/i, ''))
    take(await f.text(), f.name)
  }

  const header = read?.rows?.length ? (head ? read.rows[0] : read.rows[0].map((_, i) => `Column ${i + 1}`)) : []
  const body = useMemo(() => (read?.rows ? (head ? read.rows.slice(1) : read.rows) : []), [read, head])
  const missing = read ? mappingMissing(map) : []
  const clean = useMemo(() => (body.length && !missing.length
    ? cleanList(body, map, { licensed: terms.licensed || [], existing, dnc: source === 'sample' ? SAMPLE_DNC : [] })
    : null), [body, map, missing.length, terms.licensed, existing, source])
  const each = terms.delivered_cents ?? 2000
  const fit = listFit(draft ? draft.callable : clean?.callable || 0, draft ? null : terms.limits)
  const removed = draft ? draft.removed : clean?.counts
  const tooMany = body.length > 5000
  const owed = (terms.owed || 0) > 0
  // Real accounts: closed until Ohvara turns texting on (reactivation_live). Sample always lets you try it.
  const closed = terms.unavailable || (source === 'real' && !terms.loading && !terms.live)
  const picked = types.find(t => t.key === ltype)
  const canStart = !!clean && !fit.empty && attest && !!picked && !busy && !tooMany && !closed && !owed && !terms.loading

  const start = async () => {
    setBusy(true); setErr(null)
    try {
      let d = draft
      if (!d) {
        const rows = (clean.kept.concat(clean.removed)).map(c => ({ first: c.first, last: c.last, phone: c.phone || c.rawPhone, state: c.state || c.rawState,
          age: c.age, mortgage_cents: c.mortgage_cents, lead_date: c.lead_date, source: c.source }))
        d = await rx.create(name.trim() || (one ? `Added by hand: ${person.name.trim()}` : 'Old leads'), rows, attest, existing, ltype)
        setDraft(d)
      }
      const r = await rx.start(d.list_id)
      setDone({ ...d, card: r?.card, waits: picked && !picked.live })
      note(source === 'sample' ? 'List started. Sample only, nothing was charged' : picked && !picked.live ? 'Card checked. Your list is in, waiting for its texts' : 'Card checked. Your list has started')
    } catch (e) {
      setErr(why(e))
    } finally { setBusy(false) }
  }

  const footer = done
    ? <button type="button" className="tp-primary fx-accent" onClick={close}>Done</button>
    // P956: no payments inside the phone app (P775 rule); the card check happens on the website.
    : read && !read.error && clean && isNativeApp() ? <small className="rx-fine">{NATIVE_BILLING_TEXT} Start this list there.</small>
    : read && !read.error && clean ? <>
      <label className="tp-check rx-attest"><input type="checkbox" checked={attest} onChange={e => setAttest(e.target.checked)} /><span>{REACT_ATTEST}</span></label>
      <button type="button" className="tp-primary fx-accent" disabled={!canStart} onClick={start}>
        <ShieldCheck size={16} aria-hidden="true" />{busy ? 'Checking your card…' : fit.empty ? 'Nobody left to text' : 'Check card & start'}
      </button>
      <small className="rx-fine">Free to start. We place a $1 hold to check your card and release it at once. You’re charged <span className="tp-money">{usd0(each)}</span> only when someone books or replies wanting a call (a hot lead). Shows as OHVARA LEADS.</small>
    </> : null

  return (
    <Drawer open={open} onClose={close} title={one ? 'Add a lead' : 'Import leads'} sub={one ? `Someone who asked about coverage? Add them and we’ll text them for you. If they want to talk they come to you as a hot lead or book on your calendar. ${reactPriceLine(each)}` : `Got your own leads? Import them and we’ll text every one for you. Anyone who wants to talk comes to you as a hot lead or books on your calendar. ${reactPriceLine(each)}`} footer={footer}>
      {done ? (
        <div className="rx-done" role="status">
          <CircleCheck size={28} aria-hidden="true" />
          <b>{one ? (done.callable ? `${person.name.trim() || 'They'}’re ready to text` : 'We can’t text them') : `${done.callable.toLocaleString('en-US')} people ready to text`}</b>
          {done.waits && <p>{textsWaitLine(ltype)}</p>}
          <p>Texts go out from 8 AM to 8 PM in each person’s time zone, and never to anyone who asked us to stop. Each appointment or hot lead is <span className="tp-money">{usd0(each)}</span>; you see the person’s name and number once it’s paid.</p>
        </div>
      ) : <>
        {closed && <p className="bi-err" role="status"><TriangleAlert size={15} aria-hidden="true" />Importing opens soon. You can’t send a list yet.</p>}
        {owed && <p className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />{CARD_WORDS.card_owed}</p>}
        {limitsLine(terms.limits) && <p className="rx-note">{limitsLine(terms.limits)}</p>}
        <Field label="Lead type" hint="What these people looked into. One type per list; we text them about that.">
          <select value={ltype} onChange={e => { setLtype(e.target.value); setDraft(null) }} aria-required="true">
            <option value="" disabled>Pick the lead type</option>
            {types.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </Field>
        {picked && !picked.live && <p className="rx-note" role="status">{textsWaitLine(ltype)}</p>}
        {one ? (
          <div className="fx-form-grid rx-one">
            <Field label="Full name"><input value={person.name} onChange={e => setPerson(p => ({ ...p, name: e.target.value }))} autoComplete="off" /></Field>
            <Field label="Phone"><PhoneInput value={person.phone} onChange={d => setPerson(p => ({ ...p, phone: d }))} /></Field>
            <Field label="State"><StateSelect value={person.state} onChange={v => setPerson(p => ({ ...p, state: v }))} /></Field>
            <Field label="Age, optional"><input value={person.age} onChange={e => setPerson(p => ({ ...p, age: e.target.value.replace(/\D/g, '').slice(0, 3) }))} inputMode="numeric" /></Field>
            <Field label="Mortgage amount, optional"><input value={person.mortgage} onChange={e => setPerson(p => ({ ...p, mortgage: e.target.value }))} inputMode="decimal" placeholder="$250,000" /></Field>
          </div>
        ) : <>
        <Field label="List name"><input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. 2024 mortgage leads" maxLength={120} /></Field>
        <div className="bi-import">
          <div className="bi-ways">
            <button type="button" className="bi-way" onClick={() => file.current?.click()}><Upload size={18} aria-hidden="true" /><b>Upload a CSV</b><small>Up to 5,000 people</small></button>
            <input ref={file} type="file" accept=".csv,text/csv,.txt" className="bi-file" aria-label="CSV file" onChange={pick} />
          </div>
          <Field label="Or paste from a sheet" hint="Copy the rows with the header row on top, then paste here.">
            <textarea value={paste} onChange={e => setPaste(e.target.value)} placeholder={'Name\tPhone\tState\tAge\tMortgage\n…'} />
          </Field>
          {paste.trim() && <button type="button" className="tp-btn ov-ghost fx-self" onClick={() => take(paste, 'your paste')}><ClipboardPaste size={15} />Read the paste</button>}
          {read?.error && <p className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />{read.error}</p>}
        </div>
        </>}

        {read && !read.error && <>
          {!one && <section className="rx-map" aria-label="Which column is which">
            <header><b>Which column is which</b><small>Read {body.length} row{body.length === 1 ? '' : 's'} from {read.from}</small></header>
            <label className="tp-check rx-head"><input type="checkbox" checked={head} onChange={e => { setHead(e.target.checked); setMap(e.target.checked ? guessMapping(read.rows[0]) : {}); setDraft(null) }} /><span>The first row is the column names</span></label>
            <div className="rx-fields">
              {REACT_FIELDS.map(f => (
                <label key={f.key} className="tp-field">
                  <span>{f.label}{OPTIONAL.has(f.key) ? ', optional' : ''}</span>
                  <select value={map[f.key] ?? ''} onChange={e => { setDraft(null); setMap(m => { const n = { ...m }; if (e.target.value === '') delete n[f.key]; else n[f.key] = Number(e.target.value); return n }) }}>
                    <option value="">Not in the list</option>
                    {header.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {!picked && <p className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />Pick the lead type above.</p>}
            {missing.length > 0 && <p className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />Pick the column for {missing.map(k => (k === 'name' ? 'the name' : FIELD_LABEL[k].toLowerCase())).join(' and ')}.</p>}
            {tooMany && <p className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />Up to 5,000 people per list. Split it in two.</p>}
          </section>}
          {one && !picked && <p className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />Pick the lead type above.</p>}

          {clean && (
            <section className="rx-preview" aria-label="Who we’ll text">
              <div className="rx-row is-total"><span>People in the list</span><b className="tp-money">{(draft?.uploaded ?? clean.total).toLocaleString('en-US')}</b></div>
              {[...REMOVED_ORDER, 'over_limit'].filter(k => removed?.[k]).map(k => (
                <div key={k} className="rx-row is-off"><span>{REMOVED_LABEL[k]}</span><b className="tp-money">−{removed[k].toLocaleString('en-US')}</b></div>
              ))}
              {!draft && fit.over > 0 && <div className="rx-row is-off"><span>{REMOVED_LABEL.over_limit}</span><b className="tp-money">−{fit.over.toLocaleString('en-US')}</b></div>}
              <div className="rx-row is-left"><span>We’ll text</span><b className="tp-money">{fit.fits.toLocaleString('en-US')}</b></div>
              <div className="rx-row is-price"><span>Upload</span><b className="tp-money">Free</b></div>
              <div className="rx-row is-price"><span>Each appointment or hot lead</span><b className="tp-money">{usd0(each)}</b></div>
              {fit.empty && <p className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />Nobody is left to text in this list.</p>}
              <p className="rx-note">We text your leads up to 6 times over 3 weeks and stop the moment they reply. If they want to talk and Taking live transfers is on, you get a hot lead alert to call them; if it’s off, they get a link to book a time. The same person is never charged twice. Anyone who says no or texts STOP is never texted again.</p>
            </section>
          )}
        </>}
        {err && <p className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />{err}</p>}
      </>}
    </Drawer>
  )
}

const HOVER = {
  waiting_scrub: 'Getting your list ready. Texts start soon.',
  paused: 'Paused by our team while we look at it.',
  card: `A ${reactPer()} charge was declined. Update your card in Billing and texts start again.`,
}

// One card per list: texted / replied / hot leads / booked / remaining. P1100: hot leads sit on top (HotLeads).
export function ReactivationCards() {
  const rx = useReactivation()
  const { lists = [] } = rx.useLists()
  const types = rx.useLeadTypes ? rx.useLeadTypes() : mergeLeadTypes(null)
  const shown = lists.filter(l => l.status !== 'cancelled')
  return (
    <>
      <HotLeads rx={rx} />
      {shown.length > 0 && (
        <div className="rx-cards" role="region" aria-label="Your imported lists">
          {shown.map(l => <ListCard key={l.id} l={l} rx={rx} live={types.find(t => t.key === (l.lead_type || 'mortgage_protection'))?.live ?? true} />)}
        </div>
      )}
    </>
  )
}

const minsAgo = iso => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
const agoText = iso => { const m = minsAgo(iso); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
// P1126 (Brayden, Dec 3): Hot leads are simply marked Hot. Call (or copy the number), then one of four results:
// No answer (off Hot leads, back to the follow-up texts; a reply wanting to talk makes them hot again), Follow up (a
// day and time on the calendar), Not interested, Sold (the one Sold flow: Submit with Servicing, else one tap). After
// Call the card asks how it went until they pick one.
const HOT_RESULTS = [['no_answer', 'No answer', PhoneOff], ['follow_up', 'Follow up', CalendarClock], ['not_interested', 'Not interested', Ban], ['sold', 'Sold', BadgeCheck]]
const hotLead = h => {
  const [first, ...rest] = String(h.name || 'Your lead').trim().split(/\s+/)
  return { id: h.lead_id, first_name: first, last_name: rest.join(' '), phone: h.phone, state: h.state, city: h.city || '', hot: true, stage: 'hot', product: h.lead_type }
}
export function HotLeads({ rx: given }) {
  const own = useReactivation()
  const rx = given || own
  const { leads = [] } = rx.useHotLeads ? rx.useHotLeads() : { leads: [] }
  const note = useNote()
  const [busy, setBusy] = useState(null)
  const [asking, setAsking] = useState({})
  const [prompt, setPrompt] = useState(null) // { h, start }
  const open = leads.filter(h => (h.status || 'hot') === 'hot' && !h.outcome)
  if (!open.length && !prompt) return null
  const noAnswer = async h => {
    setBusy(h.lead_id)
    try { await rx.noAnswer(h.lead_id); note(`${h.name || 'They'}: back to the follow-up texts. If they reply wanting to talk, they’re hot again`) } catch (e) { note(e.message) } finally { setBusy(null) }
  }
  const pick = (h, k) => (k === 'no_answer' ? noAnswer(h) : setPrompt({ h, start: k }))
  return (
    <section className="rx-hot" role="region" aria-label="Hot leads">
      <header><Flame size={16} aria-hidden="true" /><b>Hot leads</b><small>They replied to your texts and want to talk.</small></header>
      <ul>
        {open.map(h => {
          const ask = !!h.called_at || !!asking[h.lead_id]
          return (
            <li key={h.lead_id} className={`fx-tile rx-hot-row${ask ? ' is-ask' : ' is-now'}`} data-hot={ask ? 'ask' : 'new'}>
              <div className="rx-hot-who">
                <span className="rx-hot-name"><b>{h.name || 'Your lead'}</b><Chip tone="rose">Hot</Chip></span>
                <small>{[h.state, leadTypeLabel(h.lead_type, true), agoText(h.hot_at)].filter(Boolean).join(' · ')}</small>
                {h.reply && <q>{h.reply}</q>}
              </div>
              <div className="rx-hot-acts">
                <CallOrCopy phone={h.phone} target={targetOf('lead', { id: h.lead_id, name: h.name, phone: h.phone })}
                  onCall={() => { setAsking(a => ({ ...a, [h.lead_id]: true })); if (!h.called_at) rx.called(h.lead_id).catch(() => {}) }} />
              </div>
              <div className={`rx-hot-res${ask ? ' is-ask' : ''}`} role="group" aria-label={`How did it go with ${h.name || 'them'}?`}>
                {ask && <b className="rx-hot-q">How did it go?</b>}
                {HOT_RESULTS.map(([k, label, Icon]) => (
                  <button key={k} type="button" className="tp-btn ov-ghost sm" data-result={k} disabled={busy === h.lead_id} onClick={() => pick(h, k)}><Icon size={14} aria-hidden="true" />{label}</button>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
      {prompt && <OutcomePrompt lead={hotLead(prompt.h)} start={prompt.start} onClose={() => setPrompt(null)} onSaved={r => rx.resolved?.(prompt.h.lead_id, r)} />}
    </section>
  )
}

function ListCard({ l, rx, live = true }) {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const p = l.progress || {}
  const [tone, word] = listStatusOf(l, live)
  const waits = !live && ['working', 'waiting_scrub'].includes(l.status)
  const cardPaused = l.status === 'paused' && l.pause_kind === 'card'
  const total = p.total || l.callable || 0
  const pct = total ? Math.round(((p.texted ?? p.worked ?? 0) / total) * 100) : 0
  const unstarted = l.status === 'draft'
  const start = async () => {
    setBusy(true)
    try {
      await rx.start(l.id)
      note('Card checked. Your list has started')
    } catch (e) { note(why(e)) } finally { setBusy(false) }
  }
  const drop = async () => { setBusy(true); try { await rx.discard(l.id) } catch (e) { note(e.message) } finally { setBusy(false) } }
  const N = [['Texted', p.texted ?? p.worked], ['Replied', p.replied ?? p.reached], ['Hot leads', p.hot], ['Booked', p.booked], ['Remaining', p.remaining]]
  return (
    <article className="fx-tile rx-card">
      <header title={HOVER[cardPaused ? 'card' : l.status] || undefined}><span className="rx-ic" aria-hidden="true"><RotateCcw size={15} /></span><b title={l.name}>{l.name}</b><Chip tone={tone}>{word}</Chip></header>
      {l.lead_type && <small className="rx-type">{leadTypeLabel(l.lead_type)}</small>}
      {cardPaused && <p className="rx-note" role="status">{HOVER.card}</p>}
      {waits && <p className="rx-note" role="status">{waitCardLine(l.lead_type)}</p>}
      {unstarted && isNativeApp() ? <p className="rx-note">{l.callable} people · {NATIVE_BILLING_TEXT} Start this list there.</p>
      : unstarted ? (
        <div className="rx-unpaid">
          <span>{l.callable} people · <b className="tp-money">Free</b> to start</span>
          <span className="rx-acts">
            <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={start}><ShieldCheck size={14} aria-hidden="true" />{busy ? 'Checking…' : 'Start'}</button>
            <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={drop} aria-label={`Remove ${l.name}`}><Trash2 size={14} aria-hidden="true" /></button>
          </span>
        </div>
      ) : <>
        <dl className="rx-n">{N.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="tp-money">{(v || 0).toLocaleString('en-US')}</dd></div>)}</dl>
        <div className="rx-prog"><div className="rx-bar" role="progressbar" aria-label={`${pct}% texted`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div><small className="tp-num">{pct}% texted</small></div>
        {l.delivered > 0 && <small className="rx-fine">{l.delivered} delivered · <span className="tp-money">{usd0(l.charged_cents || 0)}</span> charged</small>}
      </>}
    </article>
  )
}
