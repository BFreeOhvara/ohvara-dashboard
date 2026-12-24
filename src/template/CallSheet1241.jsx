// P1241 — the call sheet: filled in while the agent is on the phone, one screen, in the order a call goes. It saves as they
// type (lib/callSheetStore1241.js) and sits beside the page on a computer, so the Dialer and the lead stay in reach; on a
// phone it's the whole screen. Every way in is one button (SheetButton) or the Call sheets list.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, BadgeCheck, CalendarClock, Check, ChevronRight, ClipboardList, CloudOff, Lock, Phone, PhoneOff, Plus, Search, Send, ShieldAlert, Trash2, UserPlus, X } from 'lucide-react'
import { HEALTH_LINE, NEEDED, PRIVATE_LINE, REASONS, RELS, SECTIONS, SOURCES, TOBACCO, TYPES, ageOf, dateFrom, dateWords, digits, firstOf, missing, nameOfSheet, refusedWords, shareLink, shareText, typeLabel, working, onlyBlanks } from '../lib/callSheet1241'
import { useAllAgain } from '../hooks/callSheetReal1241'
import { clockOf, clocksBetween, dateOf, instantOf } from '../lib/callSlots'
import { Chip, Field, PillTabs, Seg, useNote } from './kit'
import { Select } from './Select'
import { StateSelect } from './StateSelect'
import { CarrierSelect } from './CarrierSelect'
import { PhoneInput } from './PhoneInput'
import { apOf, apWords, PRODUCT_CHOICES } from './saleAp1169.js'
import { useSampleActions, useSampleLeads, useSampleSettings } from './data'
import { formatPhone } from './phoneMask'
import { paths } from './paths'
import { usePhone } from './m/phone'
import { useCallSheets } from './useCallSheet1241'
import './callSheet1241.css'

const ORDINAL = n => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`
const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: ORDINAL(i + 1) }))
const TYPE_OPTIONS = TYPES.map(k => ({ value: k, label: typeLabel(k) }))
const SOURCE_OPTIONS = SOURCES.map(([value, label]) => ({ value, label }))
const CLOCKS = clocksBetween(8 * 60, 20 * 60)
const HAPPENED = { open: ['apricot', 'Not finished'], sold: ['green', 'Sold'], not_sold: ['blue', 'Not sold'] }
const chipOf = s => (s.status === 'not_sold' ? (s.next_at ? ['blue', 'Follow up'] : ['mute', 'Not interested']) : HAPPENED[s.status] || HAPPENED.open)

// ── ways in ──
export function SheetButton({ lead = null, came = 'lead', onCall = false, className = 'tp-btn ov-ghost', label = null, source = null }) {
  const { on, store } = useCallSheets()
  if (!on) return null
  const have = lead && store.find(lead.id)
  return <button type="button" className={`cs-open ${className}`} data-call-sheet-open onClick={() => store.open({ lead: lead && source ? { ...lead, sheetSource: source } : lead, came, onCall })}><ClipboardList size={15} aria-hidden="true" />{label || (have ? 'Open call sheet' : 'Call sheet')}</button>
}
// Leads page: a blank sheet for someone who isn't a lead yet, and every sheet so far.
export function SheetTools({ phone = false }) {
  const { on, store, sheets } = useCallSheets()
  if (!on) return null
  const n = Object.values(sheets).filter(s => s.status === 'open').length
  const cls = phone ? 'ma-chip ma-press' : 'fx-pillbtn'
  return (
    <div className={`cs-tools${phone ? ' is-phone' : ''}`} data-sheet-tools>
      <button type="button" className={cls} onClick={() => store.open({ came: 'new' })} data-new-call><Phone size={15} aria-hidden="true" />New call</button>
      <button type="button" className={cls} onClick={() => store.list()} data-sheets-list><ClipboardList size={15} aria-hidden="true" />Call sheets{n > 0 && <b className="cs-n tp-money" aria-label={`${n} not finished`}>{n}</b>}</button>
    </div>
  )
}

// ── the panel ──
export function CallSheets() {
  const cs = useCallSheets(); const { store, view, open, sheets, on } = cs
  const phone = usePhone(); const box = useRef(null)
  const { data: leads } = useSampleLeads()
  useEffect(() => { store?.sampleLeads?.(leads) }, [store, leads])
  useEffect(() => {
    if (!store) return undefined
    const back = () => store.retryNow(); const away = () => { if (document.visibilityState === 'hidden') store.flush() }
    window.addEventListener('online', back); document.addEventListener('visibilitychange', away)
    return () => { window.removeEventListener('online', back); document.removeEventListener('visibilitychange', away) }
  }, [store])
  const shown = on && !!view
  useEffect(() => { if (!shown || phone) return undefined; document.documentElement.classList.add('cs-beside'); return () => document.documentElement.classList.remove('cs-beside') }, [shown, phone])
  useEffect(() => { if (shown) box.current?.focus({ preventScroll: true }) }, [shown, open])
  if (!shown) return null
  const s = view === 'sheet' ? sheets[open] : null
  // Escape closes the sheet, never the lead behind it. Everything is saved already.
  const onKey = e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); store.close() } }
  return createPortal(
    <section className={`tp fx cs${phone ? ' is-phone' : ''}`} role="dialog" aria-label={s ? `Call sheet, ${nameOfSheet(s)}` : 'Call sheets'} tabIndex={-1} ref={box} onKeyDown={onKey} data-call-sheet={s ? s.status : 'list'}>
      {s ? <Sheet key={open} cs={cs} s={s} phone={phone} /> : <SheetList cs={cs} />}
    </section>, document.body)
}

function Saved({ save, error }) {
  if (save === 'offline') return <span className="cs-save is-off" role="status" data-save="offline"><CloudOff size={14} aria-hidden="true" />No internet. Kept here</span>
  if (save === 'error') return <span className="cs-save is-off" role="alert" data-save="error">{error || 'Not saved'}</span>
  return <span className="cs-save" role="status" data-save={save}>{save === 'saving' ? 'Saving…' : <><Check size={14} aria-hidden="true" />Saved</>}</span>
}

function Sheet({ cs, s, phone }) {
  const { store, save, error, known, sheets } = cs
  const [step, setStep] = useState(null)                                      // null | 'sold' | 'not_sold' | 'wrong'
  const body = useRef(null)
  const refused = cs.refused[s.id] || {}
  const left = missing(s)
  const near = known[s.id]
  const other = s.with_sheet ? sheets[s.with_sheet] : Object.values(sheets).find(x => x.with_sheet === s.id)
  const jump = k => {
    const f = body.current?.querySelector(`[data-f="${k}"]`); if (!f) return
    f.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    f.querySelector('input, textarea, button')?.focus({ preventScroll: true })
  }
  const set = useCallback((k, v) => store.edit(s.id, k, v), [store, s.id])
  const useIt = () => { store.change(s.id, { ...(near.kind === 'lead' ? { lead_id: near.id } : {}), info: onlyBlanks(s.info, { name: near.name, state: near.state, city: near.city, email: near.email, lead_type: near.lead_type }) }) }
  const pct = Math.round(((NEEDED.length - left.length) / NEEDED.length) * 100)
  const done = s.status !== 'open'
  const [chip, words] = chipOf(s)

  return (
    <>
      <header className="cs-top">
        {step ? <button type="button" className="fx-x" aria-label="Back to the sheet" onClick={() => setStep(null)}><ArrowLeft size={18} /></button>
          : <button type="button" className="fx-x" aria-label="All call sheets" onClick={() => { store.close(); store.list() }}><ClipboardList size={18} /></button>}
        <div className="cs-who"><h2>{nameOfSheet(s)}</h2><Saved save={save} error={error} /></div>
        {done && !step && <Chip tone={chip}>{words}</Chip>}
        <button type="button" className="fx-x" aria-label="Close. Everything is saved" onClick={() => store.close()} data-sheet-close><X size={18} /></button>
      </header>
      {step === 'sold' ? <Sold cs={cs} s={s} onBack={() => setStep(null)} jump={k => { setStep(null); setTimeout(() => jump(k), 60) }} />
        : step === 'not_sold' ? <NotSold cs={cs} s={s} onBack={() => setStep(null)} jump={k => { setStep(null); setTimeout(() => jump(k), 60) }} />
        : <>
          <div className="cs-body" ref={body}>
            {s.status === 'sold' && <SoldDone cs={cs} s={s} />}
            {s.status === 'not_sold' && <p className="cs-line" data-not-sold><CalendarClock size={16} aria-hidden="true" /><span>{s.reason}.{s.next_at ? ` Follow up ${whenWords(s.next_at)}.` : ' No follow up.'}</span></p>}
            {s.from && <p className="cs-line"><UserPlus size={16} aria-hidden="true" /><span>{s.from} already asked these. Everything is filled in for you.</span></p>}
            {near && !s.lead_id && (
              <div className="cs-known" role="status" data-known={near.kind}>
                <span><b>{near.name}</b> {near.kind === 'lead' ? 'is already one of your leads.' : `is already your client${near.carrier ? ` (${near.carrier})` : ''}.`}</span>
                {(near.kind === 'lead' || Object.keys(onlyBlanks(s.info, { name: near.name, state: near.state })).length > 0) && <button type="button" className="fx-pillbtn" onClick={useIt} data-use-known>Use what we have</button>}
              </div>
            )}
            <section className="cs-need" aria-label="Still needed for the app" data-needed={left.length}>
              <p><b>{left.length ? 'Still needed for the app' : 'You have everything for the app'}</b><span className="tp-money">{NEEDED.length - left.length}/{NEEDED.length}</span></p>
              <i className="cs-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></i>
              {left.length > 0 && <div className="cs-chips">{left.map(m => <button type="button" key={m.k} onClick={() => jump(m.k)} data-need={m.k}>{m.label}</button>)}</div>}
            </section>
            {SECTIONS.map(sec => (
              <section className="cs-sec" key={sec.key} aria-label={sec.title}>
                <h3>{sec.title}{sec.lock && <small><Lock size={12} aria-hidden="true" />{HEALTH_LINE}</small>}</h3>
                <div className="cs-grid">
                  {sec.fields.map(f => <Answer key={f.k} f={f} value={s[f.g]?.[f.k] || ''} bad={refused[f.k]} onChange={set} />)}
                </div>
              </section>
            ))}
            <p className="cs-never" data-never><ShieldAlert size={18} aria-hidden="true" /><span>{PRIVATE_LINE}</span></p>
            <div className="cs-more">
              {other
                ? <button type="button" className="tp-btn ov-ghost" onClick={() => store.open({ id: other.id })} data-couple><UserPlus size={15} aria-hidden="true" />{`Open ${nameOfSheet(other) === 'New call' ? 'their spouse' : firstOf(other)}’s sheet`}</button>
                : <button type="button" className="tp-btn ov-ghost" onClick={() => { const id = store.open({ came: s.came, withSheet: s.id }); store.change(id, { info: { ...pick(s.info, ['phone', 'state', 'address', 'city', 'zip', 'lead_type', 'source']), ...(s.info.name ? { ben_name: s.info.name, ben_rel: 'Spouse' } : {}) } }) }} data-add-spouse><UserPlus size={15} aria-hidden="true" />Add their spouse</button>}
              {Object.keys(s.health || {}).length > 0 && <DeleteHealth cs={cs} s={s} />}
            </div>
          </div>
          {s.status !== 'sold' && (
            <footer className="cs-foot">
              <button type="button" className="tp-primary fx-accent" onClick={() => setStep('sold')} data-sheet-sold><BadgeCheck size={16} aria-hidden="true" />Sold</button>
              <button type="button" className="tp-btn ov-ghost" onClick={() => setStep('not_sold')} data-sheet-not-sold><CalendarClock size={16} aria-hidden="true" />Not sold</button>
              {s.status === 'open' && <Wrong cs={cs} s={s} phone={phone} />}
            </footer>
          )}
        </>}
    </>
  )
}
const pick = (o, ks) => Object.fromEntries(ks.filter(k => o?.[k]).map(k => [k, o[k]]))
const whenWords = iso => `${new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} at ${new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`

// One answer. Typed text stays on the screen even when it's refused, with why, and is never kept.
function Answer({ f, value, bad, onChange }) {
  const [typed, setTyped] = useState(null)                                    // what's in the box while they're in it, or what was refused
  const isDate = f.kind === 'date'
  const shown = typed ?? (isDate ? dateWords(value) : value)
  const type = v => { setTyped(v); if (!isDate) onChange(f.k, v); else if (!v.trim()) onChange(f.k, ''); else { const d = dateFrom(v); if (d) onChange(f.k, d) } }
  const leave = () => { if (bad || (isDate && typed && !dateFrom(typed))) return; setTyped(null) }
  const wrong = isDate && typed && !dateFrom(typed) && typed.replace(/\D/g, '').length >= 8 ? 'That isn’t a date. Try 03/04/1961.' : bad ? refusedWords(bad) : null
  const age = isDate && f.k === 'dob' ? ageOf(value) : null
  const common = { value: shown, onBlur: leave, 'aria-invalid': wrong ? true : undefined, autoComplete: 'off', autoCapitalize: f.auto === 'words' ? 'words' : undefined, enterKeyHint: 'next' }
  const label = f.label
  let el
  if (f.kind === 'phone') el = <PhoneInput value={value} onChange={d => onChange(f.k, d)} autoComplete="off" />
  else if (f.kind === 'state') el = <StateSelect value={value} onChange={v => onChange(f.k, v)} />
  else if (f.kind === 'type') el = <Select label={label} placeholder="Pick one" value={value} onChange={v => onChange(f.k, v)} options={TYPE_OPTIONS} search={false} />
  else if (f.kind === 'source') el = <Select label={label} placeholder="Pick one" value={value} onChange={v => onChange(f.k, v)} options={SOURCE_OPTIONS} search={false} />
  else if (f.kind === 'rel') el = <Select label={label} placeholder="Pick one" value={value} onChange={v => onChange(f.k, v)} options={RELS} allowCustom />
  else if (f.kind === 'day') el = <Select label={label} placeholder="Day of the month" value={value} onChange={v => onChange(f.k, v)} options={DAYS} search={false} />
  else if (f.kind === 'tobacco') el = <Seg label={label} role="radiogroup" className="cs-seg" options={TOBACCO.map(([key, l]) => ({ key, label: l }))} value={value} onChange={v => onChange(f.k, v)} />
  else if (f.kind === 'long') el = <textarea rows={2} onChange={e => type(e.target.value)} {...common} enterKeyHint={undefined} />
  else el = <input type={f.mode === 'email' ? 'email' : 'text'} inputMode={isDate ? 'numeric' : f.mode} placeholder={isDate ? 'MM/DD/YYYY' : undefined} onChange={e => type(e.target.value)} {...common} />
  // A pick list isn't inside a <label>: tapping its words would open it twice.
  const Tag = ['state', 'type', 'source', 'rel', 'day', 'tobacco'].includes(f.kind) ? 'div' : 'label'
  return (
    <div className={`cs-f${f.wide ? ' is-wide' : ''}${wrong ? ' is-bad' : ''}`} data-f={f.k}>
      <Tag className="tp-field"><span>{label}{age != null && <b className="cs-age tp-money">{age}</b>}</span>{el}</Tag>
      {f.none && !value && !typed && <button type="button" className="cs-none" onClick={() => onChange(f.k, f.none)} aria-label={`${label}: ${f.none}`}>{f.none}</button>}
      {wrong ? <small className="cs-bad" role="alert" data-refused={f.k}>{wrong}</small> : f.hint && <small>{f.hint}</small>}
    </div>
  )
}

// ── Sold ──
const inDays = n => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
function useFinish(cs) {
  const { moveLead } = useSampleActions(); const again = useAllAgain()
  return (s, stage, extra) => { if (cs.real) again(); else if (s.lead_id) moveLead(s.lead_id, stage, extra) }
}
function Sold({ cs, s, onBack, jump }) {
  const [f, setF] = useState({ ap: '', carrier: '', product: '', number: '', draft: '', approved: null })
  const [bad, setBad] = useState(null); const [busy, setBusy] = useState(false)
  const finish = useFinish(cs)
  const set = k => v => { setF(x => ({ ...x, [k]: v })); setBad(null) }
  const save = async () => {
    const ap = apOf(f.ap); const d = f.draft || null
    const why = !s.info.name ? ['name', 'Add their name first.'] : digits(s.info.phone).length !== 10 ? ['phone', 'Add their phone number first.']
      : !ap ? ['ap', 'Add the annual premium, like 1,176.'] : !f.carrier ? ['carrier', 'Pick the carrier.'] : f.approved == null ? ['approved', 'Is it approved yet?'] : f.approved && !d ? ['draft', 'Add the draft date.'] : null
    if (why) { setBad(why); if (['name', 'phone'].includes(why[0])) jump(why[0]); return }
    setBusy(true)
    const r = await cs.store.sold(s.id, { ap, carrier: f.carrier, product: f.product || null, policy_number: f.number.trim() || null, draft: d, approved: f.approved })
    setBusy(false)
    if (!r.ok) { setBad([r.field || 'all', r.text]); return }
    finish(r.data, 'sold', { sale: { ap, carrier: f.carrier, product: f.product || null } }); onBack()
  }
  return (
    <>
      <div className="cs-body cs-step" data-step="sold">
        <h3 className="cs-big">Sold. Nice work.</h3>
        <div className="cs-grid">
          <Field label="Annual premium (AP)"><span className="sl-ap"><i aria-hidden="true">$</i><input value={f.ap} onChange={e => set('ap')(e.target.value)} inputMode="decimal" placeholder="1,176" aria-invalid={bad?.[0] === 'ap' || undefined} data-sold-ap autoFocus /></span></Field>
          <div className="tp-field"><span>Carrier</span><CarrierSelect value={f.carrier} onChange={set('carrier')} by="agent" /></div>
          <Field label="Policy number" hint="Skip it if you don’t have it yet"><input value={f.number} onChange={e => set('number')(e.target.value)} autoComplete="off" data-sold-number /></Field>
          <div className="tp-field"><span>Product</span><Select label="Product" placeholder="Pick a product" value={f.product} onChange={set('product')} options={PRODUCT_CHOICES} search={false} /></div>
          <Field label="First draft date"><input type="date" value={f.draft} onChange={e => set('draft')(e.target.value)} aria-invalid={bad?.[0] === 'draft' || undefined} data-sold-draft /></Field>
          <div className="cs-f is-wide"><div className="tp-field"><span>Is it approved?</span><Seg label="Is it approved?" role="radiogroup" className="cs-seg" options={[{ key: 'yes', label: 'Approved' }, { key: 'no', label: 'Waiting on the carrier' }]} value={f.approved == null ? '' : f.approved ? 'yes' : 'no'} onChange={v => set('approved')(v === 'yes')} /></div></div>
        </div>
        {bad && <p className="cs-bad" role="alert">{bad[1]}</p>}
      </div>
      <footer className="cs-foot"><button type="button" className="tp-primary fx-accent" onClick={save} disabled={busy} data-sold-save>{busy ? 'Saving…' : 'Mark sold'}</button><button type="button" className="tp-btn ov-ghost" onClick={onBack}>Back</button></footer>
    </>
  )
}

function SoldDone({ cs, s }) {
  const go = useNavigate(); const note = useNote(); const [draft, setDraft] = useState(s.sale?.draft || ''); const [bad, setBad] = useState(null)
  const again = useFinish(cs); const phone = usePhone()
  const sale = s.sale || {}; const text = shareText(s)
  const approve = async () => { if (!draft) { setBad('Add the draft date.'); return } const r = await cs.store.approved(s.id, draft); if (!r.ok) setBad(r.text); else again(r.data, 'sold', {}) }
  // The agent presses send: their own share sheet on a phone, WhatsApp on a computer.
  const share = async () => {
    if (phone && navigator.share) { try { await navigator.share({ text }) } catch { /* closed it */ } return }
    window.open(shareLink(text), '_blank', 'noopener')
  }
  const copy = async () => { try { await navigator.clipboard.writeText(text); note('Copied') } catch { note.bad('Press and hold the message to copy it') } }
  const serve = cs.servicing && !s.policy_id
  const toSubmit = () => {
    const [first, ...rest] = nameOfSheet(s).split(/\s+/)
    const lead = { id: s.lead_id, first_name: first, last_name: rest.join(' '), phone: s.info.phone, city: s.info.city || '', state: s.info.state || '', email: s.info.email || '', hot: true }
    cs.store.close(); go(paths.submit(s.lead_id || undefined), { state: { lead, sheet: { name: nameOfSheet(s), phone: digits(s.info.phone), city: s.info.city || '', state: s.info.state || '', email: s.info.email || '', carrier: sale.carrier || '', policyNumber: sale.policy_number || '', ap: String(sale.ap || ''), product: sale.product || '', draftDay: sale.draft && Number(sale.draft.slice(8)) <= 28 ? String(Number(sale.draft.slice(8))) : '' } } })
  }
  return (
    <section className="cs-sold" data-sold-done={sale.approved ? 'approved' : 'waiting'}>
      <p className="cs-ap"><b className="tp-money">{apWords(sale.ap)}</b><span>{[sale.carrier, sale.product].filter(Boolean).join(', ')}</span></p>
      <ul>
        <li><Check size={15} aria-hidden="true" />Marked Sold and counted on the leaderboard</li>
        {s.policy_id && <li><Check size={15} aria-hidden="true" />{firstOf(s)} is one of your clients now</li>}
        {s.discord === 'on' && <li data-discord="on"><Check size={15} aria-hidden="true" />Your team{'’'}s Discord gets the deal within a minute</li>}
        {s.discord === 'waiting' && <li data-discord="waiting"><CalendarClock size={15} aria-hidden="true" />Your team{'’'}s Discord gets it once it{'’'}s approved</li>}
      </ul>
      {serve && <button type="button" className="tp-primary fx-accent" onClick={toSubmit} data-to-submit>Add the servicing details<ChevronRight size={16} aria-hidden="true" /></button>}
      {sale.approved
        ? <div className="cs-share"><p>Ready for your team{'’'}s WhatsApp</p><pre data-share-text>{text}</pre>
          <div className="cs-row"><button type="button" className={serve ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} onClick={share} data-share><Send size={15} aria-hidden="true" />Share</button><button type="button" className="tp-btn ov-ghost" onClick={copy}>Copy</button></div>
          <small>You pick the group and press send. It{'’'}s only counted once.</small></div>
        : <div className="cs-share"><p>Approved yet?</p><div className="cs-row"><input type="date" className="tp-input" aria-label="First draft date" value={draft} onChange={e => { setDraft(e.target.value); setBad(null) }} data-approve-draft /><button type="button" className="tp-btn ov-ghost" onClick={approve} data-approve>It{'’'}s approved</button></div>{bad && <p className="cs-bad" role="alert">{bad}</p>}</div>}
    </section>
  )
}

// ── Not sold ──
function NotSold({ cs, s, onBack, jump }) {
  const { data: settings } = useSampleSettings()
  const tz = settings?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone
  const [why, setWhy] = useState(null); const [when, setWhen] = useState('1'); const [date, setDate] = useState(''); const [clock, setClock] = useState('10:00 AM')
  const [bad, setBad] = useState(null); const [busy, setBusy] = useState(false)
  const finish = useFinish(cs)
  const [now] = useState(() => Date.now())
  const day = when === 'pick' ? date : when === 'none' ? null : dateOf(new Date(now + Number(when) * 864e5).toISOString(), tz)
  const at = day ? instantOf(day, clock, tz) : null
  const save = async () => {
    if (!why) { setBad('Pick a reason.'); return }
    if (when !== 'none' && !at) { setBad('Pick the day.'); return }
    if (at && new Date(at) <= new Date()) { setBad('Pick a time that hasn’t passed.'); return }
    if (at && !s.info.name) { jump('name'); return }
    if (at && digits(s.info.phone).length !== 10) { jump('phone'); return }
    setBusy(true); const r = await cs.store.notSold(s.id, why, at ? new Date(at).toISOString() : null); setBusy(false)
    if (!r.ok) { setBad(r.text); return }
    finish(r.data, at ? 'follow_up' : 'not_interested', at ? { slotIso: new Date(at).toISOString() } : {}); onBack()
  }
  return (
    <>
      <div className="cs-body cs-step" data-step="not-sold">
        <h3 className="cs-big">What happened?</h3>
        <div className="cs-pick" role="radiogroup" aria-label="Why">{REASONS.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={why === k} className={why === k ? 'is-on' : ''} onClick={() => { setWhy(k); setBad(null) }} data-reason={k}>{l}</button>)}</div>
        <h3 className="cs-big">Call back when?</h3>
        <div className="cs-pick" role="radiogroup" aria-label="When">{[['1', 'Tomorrow'], ['3', 'In 3 days'], ['7', 'Next week'], ['pick', 'Pick a day'], ['none', 'Don’t follow up']].map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={when === k} className={when === k ? 'is-on' : ''} onClick={() => { setWhen(k); setBad(null) }} data-when={k}>{l}</button>)}</div>
        {when !== 'none' && <div className="cs-grid">
          {when === 'pick' && <Field label="Day"><input type="date" min={inDays(0)} value={date} onChange={e => { setDate(e.target.value); setBad(null) }} data-next-day /></Field>}
          <div className="tp-field"><span>Time</span><Select label="Time" value={clock} onChange={setClock} options={CLOCKS} search={false} /></div>
        </div>}
        <p className="cs-line"><CalendarClock size={16} aria-hidden="true" /><span>{at ? `${firstOf(s) === 'New' ? 'They' : firstOf(s)} shows up in Leads as a follow up${` for ${new Date(at).toLocaleDateString('en-US', { weekday: 'long', timeZone: tz })} at ${clockOf(new Date(at).toISOString(), tz)}`}, with everything you typed.` : 'No follow up. This sheet is erased after 30 days.'}</span></p>
        {bad && <p className="cs-bad" role="alert">{bad}</p>}
      </div>
      <footer className="cs-foot"><button type="button" className="tp-primary fx-accent" onClick={save} disabled={busy} data-not-sold-save>{busy ? 'Saving…' : when === 'none' ? 'Save' : 'Save the follow up'}</button><button type="button" className="tp-btn ov-ghost" onClick={onBack}>Back</button></footer>
    </>
  )
}

function Wrong({ cs, s }) {
  const [ask, setAsk] = useState(false); const note = useNote()
  const go = async () => { const r = await cs.store.wrong(s.id); note(r.ok ? 'Wrong number. The sheet is erased' : r.text) }
  return ask ? <button type="button" className="tp-btn ov-ghost tp-danger" onClick={go} onBlur={() => setAsk(false)} data-wrong-yes>Erase this sheet</button>
    : <button type="button" className="tp-btn ov-ghost cs-wrong" onClick={() => setAsk(true)} data-wrong><PhoneOff size={16} aria-hidden="true" />Wrong number</button>
}
function DeleteHealth({ cs, s }) {
  const [ask, setAsk] = useState(false); const note = useNote()
  const go = async () => { const r = await cs.store.deleteHealth(s.id); note(r.ok ? 'Health answers and notes deleted' : r.text); setAsk(false) }
  return ask ? <button type="button" className="tp-btn ov-ghost tp-danger" onClick={go} onBlur={() => setAsk(false)} data-health-yes>Delete health and notes for good</button>
    : <button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(true)} data-health-delete><Trash2 size={15} aria-hidden="true" />Delete health answers</button>
}

// ── every sheet, and what's working ──
function SheetList({ cs }) {
  const { store, sheets, real } = cs
  const [tab, setTab] = useState('sheets'); const [q, setQ] = useState('')
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase(); const d = q.replace(/\D/g, '')
    return Object.values(sheets).filter(s => !n || nameOfSheet(s).toLowerCase().includes(n) || (d.length > 2 && digits(s.info?.phone).includes(d))).sort((a, b) => (a.status !== 'open') - (b.status !== 'open') || String(b.updated_at).localeCompare(String(a.updated_at)))
  }, [sheets, q])
  return (
    <>
      <header className="cs-top"><div className="cs-who"><h2>Call sheets</h2></div><button type="button" className="fx-x" aria-label="Close" onClick={() => store.close()}><X size={18} /></button></header>
      <div className="cs-body">
        <PillTabs label="Call sheets" className="fx-ptabs cs-tabs" itemClass="fx-ptab" value={tab} onChange={setTab} items={[{ key: 'sheets', label: 'Sheets' }, { key: 'working', label: 'What’s working' }]} />
        {tab === 'sheets' ? <>
          {Object.keys(sheets).length > 6 && <label className="cs-find"><Search size={16} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Name or phone" aria-label="Find a call sheet" /></label>}
          {rows.length ? <ul className="cs-list">{rows.map(s => {
            const [tone, words] = chipOf(s); const left = missing(s).length
            return <li key={s.id}><button type="button" onClick={() => store.open({ id: s.id })} data-sheet-row={s.status}>
              <span><b>{nameOfSheet(s)}</b><small>{[formatPhone(s.info?.phone), s.status === 'sold' ? `${apWords(s.sale?.ap)} ${s.sale?.carrier || ''}`.trim() : s.next_at ? whenWords(s.next_at) : typeLabel(s.info?.lead_type)].filter(Boolean).join(' · ')}</small></span>
              <Chip tone={tone}>{s.status === 'sold' && !s.sale?.approved ? 'Sold, not approved yet' : s.status === 'open' && s.full && left ? `${left} to go` : words}</Chip><ChevronRight size={16} aria-hidden="true" /></button></li>
          })}</ul> : <p className="cs-empty">{q ? 'Nobody by that name or number.' : 'No call sheets yet. Start one when you’re on the phone and fill it in as you talk.'}</p>}
        </> : <Working store={store} real={real} />}
      </div>
      <footer className="cs-foot"><button type="button" className="tp-primary fx-accent" onClick={() => store.open({ came: 'new' })}><Plus size={16} aria-hidden="true" />New call</button></footer>
    </>
  )
}

function Working({ store }) {
  const [days, setDays] = useState('90'); const [by, setBy] = useState('lead_type'); const [r, setR] = useState(null); const [err, setErr] = useState(false)
  useEffect(() => { let on = true; store.stats(Number(days)).then(x => { if (on) { setR(x); setErr(false) } }, () => on && setErr(true)); return () => { on = false } }, [store, days])
  const rows = working(r?.rows || [], by); const top = Math.max(1, ...rows.map(x => x.ap))
  return (
    <div className="cs-work" data-working>
      <div className="cs-row"><Seg label="Group by" options={[{ key: 'lead_type', label: 'Lead type' }, { key: 'source', label: 'Source' }]} value={by} onChange={setBy} /><Seg label="How far back" options={[{ key: '30', label: '30 days' }, { key: '90', label: '90 days' }, { key: '365', label: 'Year' }]} value={days} onChange={setDays} /></div>
      {err ? <p className="cs-empty">Couldn{'’'}t load this. Check your internet and open it again.</p> : !r ? null : rows.length === 0 ? <p className="cs-empty">Nothing yet. Once you talk to people, this shows which leads turn into sales.</p>
        : <table><thead><tr><th scope="col">{by === 'source' ? 'Source' : 'Lead type'}</th><th scope="col">Talked to</th><th scope="col">Sold</th><th scope="col">AP</th></tr></thead>
          <tbody>{rows.map(x => <tr key={x.key || 'none'}><th scope="row">{x.label}<i aria-hidden="true"><i style={{ width: `${Math.max(2, (x.ap / top) * 100)}%` }} /></i></th><td className="tp-money">{x.talked}</td><td className="tp-money">{x.sales}<small>{x.rate}%</small></td><td className="tp-money">{apWords(x.ap)}</td></tr>)}</tbody></table>}
    </div>
  )
}
