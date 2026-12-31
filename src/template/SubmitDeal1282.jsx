// P1282 (Brayden, Dec 29) — Submit a deal: one short form (about 15 seconds) for every sale, from Overview, Leads, search, the
// Sold result and Athena. Mounted once per shell (DealHost). After Submit it says only what really happened (lib/deals1282.js
// statusLine) and follows it until both posts are out. A deal waiting on the carrier sits under the button until it's approved.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BadgeCheck, CalendarClock, Check, ChevronRight, CloudOff, ListChecks, Pencil, Phone, Plus, Trophy, Undo2, UserRound } from 'lucide-react'
import { apWords, PRODUCT_CHOICES } from './saleAp1169.js'
import { countsWhere, dayWords, digits, formOf, moving, nameOf, placeLine, placesOf, sameName, sent, splitName, statusLine, today, wrong } from '../lib/deals1282.js'
import { useAllAgain } from '../hooks/callSheetReal1241'
import { Chip, Drawer, Field, Seg, useNote } from './kit'
import { Select } from './Select'
import { CarrierSelect } from './CarrierSelect'
import { PhoneInput } from './PhoneInput'
import { useSampleActions, useSampleClients, useSampleLeads } from './data'
import { agentChip } from './agentView'
import { matchPeople } from './leadLifecycle'
import { formatPhone } from './phoneMask'
import { paths } from './paths'
import { dealOf, useDeals, useTeamPlace } from './useDeals1282'
import { useCarrierProducts, usePay } from './usePay1243'
import { sameCarrier } from '../lib/pay1243.js'
import { zoneOf } from '../lib/callSlots.js'
import { bestOf, callStep, EMPTY_OLD, oldWrong } from '../lib/oldCall1281.js'
import { CallOn, OldAsk } from './OldCall1281'
import { useAct, useOldPolicies } from './useOldPolicy1250'
import './sale1169.css'
import './submitDeal1282.css'

const chipWords = l => agentChip(l)[1]
const HINT = { policy_number: 'number', old_car: 'old_carrier', best: 'old_best', at: 'old_best' }
const afterSale = (...reload) => { reload.forEach(f => f?.()) }

// ── ways in ──
export function DealButton({ className = 'tp-primary fx-accent', label = 'Submit a deal', done = null }) {
  const { on, store } = useDeals()
  return on ? <button type="button" className={`sd-open ${className}`} onClick={() => store.open({}, done)} data-submit-deal><Plus size={17} aria-hidden="true" />{label}</button> : null
}
// A person from a deal with no phone: no Call button, this instead. It opens that deal, or nothing when there isn't one.
export function AddPhone({ lead = null, client = null, className = 'tp-btn ov-ghost' }) {
  const { on, store, deals } = useDeals()
  const deal = on && dealOf(deals, { lead, client })
  return deal && !deal.phone ? <button type="button" className={`sd-open ${className}`} onClick={() => store.open({ deal, box: 'phone' })} data-add-phone><Phone size={16} aria-hidden="true" />Add a phone</button> : null
}

// ── the first draft date, with one tap for today ──
function Draft({ value, onChange, bad, label = 'First draft date' }) {
  const now = today()
  return (
    <div className="tp-field sd-draft"><span>{label}</span>
      <div className="sd-row"><input type="date" className="tp-input" aria-label={label} value={value} onChange={e => onChange(e.target.value)} aria-invalid={bad || undefined} data-deal="draft" />
        <button type="button" className={`sd-tap${value === now ? ' is-on' : ''}`} aria-pressed={value === now} onClick={() => onChange(value === now ? '' : now)} data-draft-now>Drafts right away</button></div>
    </div>
  )
}

function People({ matches, active, onPick }) {
  return (
    <div className="sd-people" role="listbox" id="sd-people" aria-label="Your leads and clients">
      {matches.map((m, i) => (
        <button key={`${m.kind}-${m.id}`} type="button" role="option" id={`sd-p-${i}`} aria-selected={i === active} className={i === active ? 'is-on' : ''} onMouseDown={e => e.preventDefault()} onClick={() => onPick(m)} data-deal-person={m.kind}>
          <span><b>{m.name}</b><small>{[m.phone || 'No phone', m.state].filter(Boolean).join(' · ')}</small></span>
          <Chip tone={m.kind === 'client' ? 'green' : 'blue'}>{m.kind === 'client' ? 'Client' : m.stage}</Chip>
        </button>
      ))}
    </div>
  )
}

// ── the form: a new deal, or one being changed ──
const personOf = l => ({ kind: 'lead', id: l.id, name: `${l.first_name || ''} ${l.last_name || ''}`.trim(), phone: l.phone, state: l.state, stage: l.hot ? 'Hot' : chipWords(l) })
function startOf(open) {
  if (open.deal) return formOf(open.deal)
  if (open.lead) { const l = open.lead; return formOf({ first: l.first_name, last: l.last_name, phone: l.rawPhone || l.phone, person: personOf(l) }) }
  return formOf(open.fill || {})
}
function Form({ open, deals }) {
  const { store, real, whatsapp, team } = deals
  const { data: leads } = useSampleLeads(); const { data: clients } = useSampleClients()
  const { moveLead } = useSampleActions(); const again = useAllAgain(); const place = useTeamPlace(); const note = useNote()
  const old = open.deal || null; const edit = !!old && !old.keep
  const [id] = useState(() => (old?.keep ? old.id : open.key))
  const [f, setF] = useState(() => startOf(open)); const [bad, setBad] = useState(old?.error ? ['all', old.error] : null)
  const [typed, setTyped] = useState(null); const [active, setActive] = useState(-1); const [ask, setAsk] = useState(null)
  const [more, setMore] = useState(!!(f.product || f.number)); const [busy, setBusy] = useState(false); const [back, setBack] = useState(false)
  // P1284: with Pay on, the carrier's real products (names only), so the deal gets its number right away. One that isn't on the list, from the
  // carrier before or from Athena, stays empty; a saved deal keeps the one it has. While the list is on its way nothing else is offered: what
  // they'd pick from the everyday list would be gone a moment later.
  const real_ = useCarrierProducts(f.carrier); const soon = real_ === undefined; const named = soon || !!real_?.length
  const fit = usePay().data?.fit; const guesses = !fit?.some(x => x.fails && sameCarrier(x.carrier, f.carrier))   // one we don't estimate: no promise
  const keep = edit && old.product && (old.carrier || '') === f.carrier ? old.product : null
  const listed = soon ? [] : named ? real_ : PRODUCT_CHOICES
  const products = [...(keep && !listed.includes(keep) ? [keep] : []), ...listed]
  const product = products.includes(f.product) ? f.product : ''
  const going = useRef(false); const box = useRef(null)
  // P1281: "Do they have an old policy to cancel?" Not asked again once it's a Yes (it has its own card then).
  const askOld = !!deals.old_on && !(edit && old.old === 'yes'); const olds = useOldPolicies(false)
  const them = !f.person ? null : f.person.kind === 'client' ? clients.find(c => c.id === f.person.id) : leads.find(l => l.id === f.person.id)
  const o = { ...EMPTY_OLD, ...f.old, best: f.old?.best || bestOf(them) }
  const setOld = v => { setF(x => ({ ...x, old: { ...EMPTY_OLD, ...x.old, ...v } })); setBad(null) }
  const set = k => v => { setF(x => ({ ...x, [k]: v, ...(k === 'draft' && x.old?.at ? { old: { ...x.old, at: null } } : {}), ...(k === 'first' || k === 'last' || k === 'phone' ? { isNew: false } : {}) })); setBad(null); setAsk(null); if (k === 'first' || k === 'last') setTyped('name'); if (k === 'phone') setTyped('phone'); setActive(-1) }
  const query = edit || f.person || !typed ? '' : typed === 'phone' ? f.phone : `${f.first} ${f.last}`.trim()
  const matches = query && !ask ? matchPeople(query, leads, clients, 4, chipWords) : []
  const show = (k, words) => { setBad([k, words]); if (k === 'number' || k === 'product') setMore(true); setTimeout(() => box.current?.querySelector(`[data-deal="${k}"]`)?.focus?.(), 30); if (k.startsWith('old')) setTimeout(() => box.current?.querySelector('[data-old-ask]')?.scrollIntoView({ block: 'nearest' }), 40) }
  useEffect(() => { if (open.box) box.current?.querySelector(`[data-deal="${open.box}"]`)?.focus() }, [open.box])
  const pick = m => {
    const n = splitName(m.name)
    setF(x => ({ ...x, first: n.first || x.first, last: n.last || x.last, phone: digits(m.phone) || x.phone, person: { kind: m.kind, id: m.id, name: m.name, phone: digits(m.phone), stage: m.stage }, isNew: false }))
    setTyped(null); setAsk(null); setBad(null)
  }
  const go = async (isNew = f.isNew, person = f.person) => {
    if (going.current) return
    const x = { ...f, product, isNew, person, old: askOld && o.yes != null ? { ...o, tz: zoneOf(them?.state, them?.city), state: them?.state || null } : null }
    const why = wrong(x, { edit }) || (askOld && !(edit && o.yes == null) ? oldWrong(o, { phone: x.phone }) : null); if (why) { show(...why); return }
    // The same name alone never joins two people: they say which one, or somebody new.
    const same = edit ? [] : sameName(x, matchPeople(`${x.first} ${x.last}`.trim(), leads, clients, 6, chipWords))
    if (same.length) { setAsk(same); setTyped(null); return }
    going.current = true; setBusy(true)
    const p = sent(x)
    const r = edit ? await store.change(old.id, p) : await store.submit(id, p)
    going.current = false; setBusy(false)
    if (!r.ok) { show(HINT[r.field] || r.field || 'all', r.text); return }
    if (real) again(); else if (!edit && p.lead_id) moveLead(p.lead_id, 'sold', { sale: { ap: p.ap, carrier: p.carrier, product: p.product }, hot: true })
    afterSale(place.reload, askOld || old?.old ? olds.again : null)
    open.done?.()
    if (edit) { note('Saved'); store.close(); return }
    store.open({ sent: r.deal })
  }
  const take = async () => {
    if (going.current) return
    if (old.keep) { store.drop(old.id); store.close(); note('Deleted. It was never sent'); return }
    going.current = true; setBusy(true); const r = await store.takeBack(old.id); going.current = false; setBusy(false)
    if (!r.ok) { setBad(['all', r.text]); return }
    if (real) again(); afterSale(place.reload); note(`${nameOf(old)}’s deal is taken back`); store.close()
  }
  const keys = e => {
    if (!matches.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(i + 1, matches.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, -1)) }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(matches[active]) }
  }
  const err = k => bad?.[0] === k || undefined
  const lone = f.person && f.first && f.last      // somebody they tapped: one line instead of three boxes
  const waits = edit && old.status === 'waiting'
  return (
    <Drawer open onClose={store.close} title={edit ? 'Change this deal' : old?.keep ? 'This deal hasn’t been sent' : 'Submit a deal'}
      footer={<><button type="submit" form="sd-form" className="tp-primary fx-accent sd-go" disabled={busy} data-deal-send>{busy ? 'Saving…' : edit ? 'Save' : 'Submit'}</button><button type="button" className="tp-btn ov-ghost" onClick={store.close}>Close</button></>}>
      <form id="sd-form" className="sd" ref={box} onSubmit={e => { e.preventDefault(); go() }} noValidate data-deal-form={edit ? 'change' : 'new'}>
        {lone ? <div className="sd-who" data-deal-who={f.person.kind}><UserRound size={18} aria-hidden="true" /><span><b>{f.first} {f.last}</b><small>{[f.person.kind === 'client' ? 'Your client' : 'Your lead', formatPhone(f.phone)].filter(Boolean).join(' · ')}</small></span>
          <button type="button" className="tp-btn ov-ghost sm" onClick={() => { setF(x => ({ ...x, person: null, first: '', last: '', phone: '' })); setTyped(null) }} data-deal-not-them>Someone else</button></div>
        : <>
          <div className="sd-two">
            <Field label="First name"><input className="tp-input" value={f.first} onChange={e => set('first')(e.target.value)} onKeyDown={keys} autoComplete="off" autoCapitalize="words" autoFocus={!open.box} aria-invalid={err('first')} aria-controls="sd-people" aria-activedescendant={active >= 0 ? `sd-p-${active}` : undefined} data-deal="first" /></Field>
            <Field label="Last name"><input className="tp-input" value={f.last} onChange={e => set('last')(e.target.value)} onKeyDown={keys} autoComplete="off" autoCapitalize="words" aria-invalid={err('last')} data-deal="last" /></Field>
          </div>
          {typed === 'name' && matches.length > 0 && <People matches={matches} active={active} onPick={pick} />}
        </>}
        {(!lone || !f.person.phone) && <>
          <Field label={askOld && o.yes ? 'Phone' : 'Phone, optional'}><PhoneInput className="tp-input" value={f.phone} onChange={set('phone')} onKeyDown={keys} invalid={!!err('phone')} autoComplete="off" data-deal="phone" /></Field>
          {typed === 'phone' && matches.length > 0 && <People matches={matches} active={active} onPick={pick} />}
        </>}
        <div className="sd-two">
          <Field label="Annual premium (AP)"><span className="sl-ap"><i aria-hidden="true">$</i><input value={f.ap} onChange={e => set('ap')(e.target.value)} inputMode="decimal" placeholder="0" autoComplete="off" aria-invalid={err('ap')} data-deal="ap" /></span></Field>
          <div className={`tp-field${err('carrier') ? ' is-bad' : ''}`}><span>Carrier</span><CarrierSelect value={f.carrier} onChange={set('carrier')} by="agent" placeholder="Pick or type" /></div>
        </div>
        {!edit && <div className={`tp-field${err('approved') ? ' is-bad' : ''}`}><span>Is it approved?</span>
          <Seg label="Is it approved?" role="radiogroup" className="sd-seg" options={[{ key: 'yes', label: 'Approved' }, { key: 'no', label: 'Waiting on the carrier' }]} value={f.approved == null ? null : f.approved ? 'yes' : 'no'} onChange={v => set('approved')(v === 'yes')} /></div>}
        {(f.approved || waits) && <Draft value={f.draft} onChange={set('draft')} bad={err('draft')} label={waits ? 'First draft date, if you know it' : 'First draft date'} />}
        {named && <div className="tp-field" data-deal-products={soon ? 'soon' : real_.length}><span>Product, optional</span><Select label="Product" placeholder={soon ? 'One moment' : 'Pick the product'} disabled={soon} value={product} onChange={set('product')} options={products} />{guesses && <small>With it, Pay knows what this one should pay.</small>}</div>}
        {more ? <div className={named ? undefined : 'sd-two'}>
          {!named && <div className="tp-field"><span>Product</span><Select label="Product" placeholder="Pick a product" value={product} onChange={set('product')} options={products} search={false} /></div>}
          <Field label="Policy number"><input className="tp-input" value={f.number} onChange={e => set('number')(e.target.value)} autoComplete="off" aria-invalid={err('number')} data-deal="number" /></Field>
        </div> : <button type="button" className="sd-more" onClick={() => setMore(true)} data-deal-more><Plus size={15} aria-hidden="true" />{named ? 'Add the policy number' : 'Add more: product, policy number'}</button>}
        {askOld && <OldAsk old={o} set={setOld} who={{ lead_id: f.person?.kind === 'lead' ? f.person.id : null, policy_id: f.person?.kind === 'client' ? f.person.id : null, state: them?.state, city: them?.city }} draft={f.draft} approved={edit ? old.status === 'approved' : f.approved !== false} bad={bad} name={f.first} />}
        {ask && <div className="sd-ask" role="group" aria-label="Is it one of these?" data-deal-ask>
          <b>{ask.length > 1 ? `You have ${ask.length} people named ${f.first} ${f.last}. Which one?` : `Is this the ${f.first} ${f.last} you already have?`}</b>
          <People matches={ask} active={-1} onPick={m => { pick(m) }} />
          <button type="button" className="tp-btn ov-ghost" onClick={() => { setAsk(null); setF(x => ({ ...x, isNew: true })); go(true) }} data-deal-new>No, someone new</button>
        </div>}
        {bad && <p className="sd-bad" role="alert" data-deal-bad={bad[0]}>{bad[1]}</p>}
        {(edit || old?.keep) && (back
          ? <div className="sd-ask" data-take-back-ask><b>{old.keep ? 'Delete it? It was never sent.' : 'Take this deal back?'}</b>{!old.keep && old.status === 'approved' && <small>It stops counting{team === false ? '' : ' and comes off the leaderboard and Discord'}{whatsapp ? ', and off WhatsApp if WhatsApp still allows it' : ''}.</small>}
            <div className="sd-row"><button type="button" className="tp-btn ov-ghost tp-danger" onClick={take} disabled={busy} data-take-back-yes>{old.keep ? 'Delete it' : 'Take it back'}</button><button type="button" className="tp-btn ov-ghost" onClick={() => setBack(false)}>Keep it</button></div></div>
          : <button type="button" className="sd-more" onClick={() => setBack(true)} data-take-back><Undo2 size={15} aria-hidden="true" />{old.keep ? 'Delete this deal' : 'Take this deal back'}</button>)}
      </form>
    </Drawer>
  )
}

// Asks again while a post is on its way: every 4 seconds, then slower.
function useFollow(store, deal) {
  const on = moving(deal); const id = deal?.id
  useEffect(() => {
    if (!on) return undefined
    let n = 0; let t = 0
    const tick = async () => { n += 1; await store.again(id); t = setTimeout(tick, n < 30 ? 4000 : 20000) }
    t = setTimeout(tick, 2500)
    return () => clearTimeout(t)
  }, [on, id, store])
}
function Line({ deal, className = '' }) {
  const Icon = deal.keep ? CloudOff : deal.status === 'waiting' ? CalendarClock : moving(deal) ? CalendarClock : Check
  return <p className={`sd-line${deal.keep ? ' is-off' : ''} ${className}`.trim()} role="status" data-deal-line><Icon size={16} aria-hidden="true" /><span>{statusLine(deal, useDeals().team)}</span></p>
}

// ── after Submit ──
function Sent({ first, deals }) {
  const { store, all, whatsapp } = deals; const go = useNavigate(); const place = useTeamPlace()
  const deal = all.find(d => d.id === first.id) || first
  useFollow(store, deal)
  // This screen's button sits where Submit was: the second tap of a double tap must not close it before they've read it.
  const shown = useRef(0); useEffect(() => { shown.current = Date.now() }, [])
  const late = fn => () => { if (Date.now() - shown.current > 500) fn() }
  const counts = deal.status === 'approved' && !deal.keep; const said = counts && place.board && placeLine(place.board)
  const olds = useOldPolicies(!!deal.old_card || deal.old === 'yes'); const [acting, act] = useAct(olds); const card = deal.old_card && ((olds.data?.items || []).find(x => x.id === deal.old_card.id) || deal.old_card)
  const toService = () => {
    const lead = deal.lead_id ? { id: deal.lead_id, first_name: deal.first, last_name: deal.last, phone: deal.phone || '', city: '', state: '', email: '', hot: true } : null
    store.close()
    go(paths.submit(deal.lead_id || undefined), { state: { lead, sheet: { name: nameOf(deal), phone: digits(deal.phone), carrier: deal.carrier || '', policyNumber: deal.policy_number || '', ap: String(deal.ap || ''), product: deal.product || '', draftDay: deal.draft && Number(deal.draft.slice(8)) <= 28 ? String(Number(deal.draft.slice(8))) : '' } } })
  }
  return (
    <Drawer open onClose={store.close} title={counts ? 'Nice work' : 'Deal saved'}
      footer={<>{deal.to_service ? <button type="button" className="tp-primary fx-accent sd-go" onClick={late(toService)} data-to-service>Add the servicing details<ChevronRight size={16} aria-hidden="true" /></button> : <button type="button" className="tp-primary fx-accent sd-go" onClick={late(store.close)} data-deal-done>Done</button>}<button type="button" className="tp-btn ov-ghost" onClick={late(() => store.open())} data-deal-another>Submit another</button></>}>
      <div className="sd" data-deal-sent={deal.status}>
        <div className="sd-sum"><b className="tp-money">{apWords(deal.ap)}</b><span>{nameOf(deal)}, {deal.carrier}{deal.draft ? `, drafts ${dayWords(deal.draft)}` : ''}</span></div>
        <Line deal={deal} />
        {said && <p className="sd-line" data-deal-place><Trophy size={16} aria-hidden="true" /><span>{said}</span></p>}
        {deal.status === 'waiting' && !deal.keep && <p className="sd-note">When the carrier approves it, tap <b>It{'’'}s approved</b> on your Overview. We remind you once if you forget.</p>}
        {counts && !whatsapp && deal.whatsapp_text && <div className="sd-wa"><small>What it would say in your team{'’'}s WhatsApp. Nothing is sent there.</small><pre data-wa-text>{deal.whatsapp_text}</pre></div>}
        {deal.keep && deal.old?.yes && <p className="sd-note" data-sent-old="kept">The call about the old policy is booked when this sends.</p>}
        {!deal.keep && card && (card.ours ? <p className="sd-note" data-sent-old="ours">Our team cancels the old policy once the new one is paid.</p> : callStep(card) && <div className="o81" data-sent-old={callStep(card)}><CallOn x={card} step={callStep(card)} busy={acting} act={act} /></div>)}
        {!deal.keep && <button type="button" className="sd-more" onClick={() => store.open({ deal })} data-deal-change><Pencil size={14} aria-hidden="true" />Change it or take it back</button>}
      </div>
    </Drawer>
  )
}

// ── waiting for approval: under the button on Overview, and in the list ──
function Waiting({ d, deals }) {
  const { store, real } = deals; const again = useAllAgain(); const place = useTeamPlace(); const note = useNote()
  const [ask, setAsk] = useState(false); const [draft, setDraft] = useState(d.draft || ''); const [bad, setBad] = useState(null); const [busy, setBusy] = useState(false)
  const save = async () => {
    if (busy) return
    if (!draft) { setBad('Add the first draft date.'); return }
    setBusy(true); const r = await (d.sheet ? store.sheetApproved(d.id, draft) : store.approved(d.id, draft)); setBusy(false)
    if (!r.ok) { setBad(r.text); return }
    if (real) again(); afterSale(place.reload)
    if (d.sheet) note(`${nameOf(d)}’s deal is approved. It counts now`); else store.open({ sent: r.deal })
  }
  return (
    <li data-waiting={d.sheet ? 'sheet' : 'deal'}>
      <div className="sd-w"><button type="button" className="sd-w-who" disabled={!!d.sheet} onClick={() => store.open({ deal: d })} aria-label={d.sheet ? undefined : `Change ${nameOf(d)}’s deal`}><b>{nameOf(d)}</b><small><span className="tp-money">{apWords(d.ap)}</span> AP, {d.carrier}</small></button>
        {!ask && <button type="button" className="tp-btn ov-ghost sm" onClick={() => setAsk(true)} data-its-approved><BadgeCheck size={15} aria-hidden="true" />It{'’'}s approved</button>}</div>
      {ask && <div className="sd-w-ask"><Draft value={draft} onChange={v => { setDraft(v); setBad(null) }} bad={!!bad} />
        {bad && <p className="sd-bad" role="alert">{bad}</p>}
        <div className="sd-row"><button type="button" className="tp-primary fx-accent sm" onClick={save} disabled={busy} data-approve-save>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="tp-btn ov-ghost sm" onClick={() => { setAsk(false); setBad(null) }}>Not yet</button></div></div>}
    </li>
  )
}
function WaitingList({ deals }) {
  if (!deals.waiting.length) return null
  return <div className="sd-waits" data-waiting-list><h3>Waiting for approval</h3><ul>{deals.waiting.map(d => <Waiting key={d.id} d={d} deals={deals} />)}</ul></div>
}

function DealList({ deals }) {
  const { store, all } = deals; const rest = all.filter(d => d.status !== 'waiting' || d.keep)
  useFollow(store, rest.find(moving))
  return (
    <Drawer open onClose={() => store.showList(false)} title="Your deals" footer={<button type="button" className="tp-primary fx-accent sd-go" onClick={() => store.open()} data-submit-deal><Plus size={17} aria-hidden="true" />Submit a deal</button>}>
      <div className="sd" data-deal-list>
        <WaitingList deals={deals} />
        {rest.length > 0 && <div className="sd-waits"><h3>Submitted</h3><ul>{rest.map(d => (
          <li key={d.id}><button type="button" className="sd-row-b" onClick={() => store.open({ deal: d })} data-deal-row={d.keep ? 'kept' : d.status}>
            <span><b>{nameOf(d)}</b><small><span className="tp-money">{apWords(d.ap)}</span> AP, {d.carrier}{d.draft ? `, drafts ${dayWords(d.draft)}` : ''}</small><small className={d.keep ? 'is-off' : ''}>{statusLine(d, deals.team)}</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>
        ))}</ul></div>}
        {!all.length && !deals.waiting.length && <p className="sd-note">Nothing yet. Every deal you submit shows here, and you can change it or take it back.</p>}
      </div>
    </Drawer>
  )
}

// The button and what's waiting, on Overview.
export function DealCard({ phone = false }) {
  const deals = useDeals(); const { on, store, all } = deals
  if (!on) return null
  const where = placesOf(deals)
  return (
    <section className={`${phone ? 'ma-glass ma-rise is-phone' : 'fx-tile'} sd-card`} aria-label="Submit a deal" data-deal-card>
      <div className="sd-card-h"><span><h2>Sold one?</h2><p>{where ? `Fill it in once. It counts right away and we post it to ${where} for you.` : `Fill it in once. ${countsWhere(deals.team)} right away.`}</p></span></div>
      <div className="sd-row"><DealButton className={`tp-primary fx-accent sd-main${phone ? ' is-wide' : ''}`} />{all.length > 0 && <button type="button" className="tp-btn ov-ghost sd-mine" onClick={() => store.showList(true)} data-my-deals><ListChecks size={16} aria-hidden="true" />Your deals</button>}</div>
      {deals.kept.length > 0 && <p className="sd-line is-off" data-deals-kept><CloudOff size={16} aria-hidden="true" /><span>{deals.kept.some(k => k.error) ? 'A deal wasn’t sent. Open Your deals to fix it' : `${deals.kept.length === 1 ? 'A deal is' : `${deals.kept.length} deals are`} kept here and sent when your internet is back`}</span></p>}
      <WaitingList deals={deals} />
    </section>
  )
}

// ── mounted once in each shell ──
export function DealHost() {
  const deals = useDeals(); const { on, ready, open, list, store } = deals
  const loc = useLocation(); const go = useNavigate()
  const ask = new URLSearchParams(loc.search).get('deals')
  // ?deals=new and ?deals=waiting: the bell, Discord's pinned post and the leader's resource open these.
  useEffect(() => {
    if (!ready || !['new', 'waiting'].includes(ask)) return
    if (on) { if (ask === 'new') store.open(); else store.showList(true) }
    const q = new URLSearchParams(loc.search); q.delete('deals'); const s = q.toString()
    go(`${loc.pathname}${s ? `?${s}` : ''}`, { replace: true, state: loc.state })
  }, [ask, on, ready, store, go, loc])
  const fresh = useCallback(() => { if (document.visibilityState !== 'hidden') store?.load() }, [store])
  useEffect(() => {
    if (!store) return undefined
    const up = () => store.retryNow()
    window.addEventListener('online', up); document.addEventListener('visibilitychange', fresh)
    return () => { window.removeEventListener('online', up); document.removeEventListener('visibilitychange', fresh) }
  }, [store, fresh])
  if (!on) return null
  return <>
    {list && !open && <DealList deals={deals} />}
    {open && (open.sent ? <Sent key={open.key} first={open.sent} deals={deals} /> : <Form key={open.key} open={open} deals={deals} />)}
  </>
}
