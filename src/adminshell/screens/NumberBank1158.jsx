import { useCallback, useMemo, useState } from 'react'
import { Search, ShoppingCart, Settings2, FileDown, Moon, Sun, Trash2, RefreshCw, X, AlertTriangle, MapPin, Info, MessageSquare } from 'lucide-react'
import { useKept } from '../../hooks/useKept'
import { PageError } from '../../components/shared/PageError'
import { LogoWait } from '../../components/shared/Loader'
import { Chip, Drawer, Switch, SampleTag, Empty, Field, Seg, useNote } from '../../template/kit'
import { useAdmSource } from '../data'
import { shownPhone } from '../../lib/deedstonePool'
import {
  SAMPLE_BANK, MAX_PER_BUY, usd, inBank, isLive, starterPlan, buyBatches, answerRate, monthlyCost, statesCovered, statusOf, assignedWord,
  registrationWord, carrierCsv, REGISTRY_FIELDS, REGISTRY_STEPS, LOG_WORD, textsNear, textingWord, planWord, ITEM_WORD, itemLabel, unusedCount,
} from '../../lib/numberBank'
import { loadBank, saveBankSettings, setBankNumber, dismissSuggestion, bankCall } from '../../hooks/numberBank'
import '../../template/team1120.css'
import './numbers916.css'
import './numberbank1158.css'
import { Pair } from '../../template/Pair1181' // P1181: equal side-by-side buttons

// P1158 — Admin › Numbers › Number bank (admins only; agents never see any of this). Every number we own: where it is,
// who holds it, its calls and answer rate, and whether it's resting. Buy (search → cost → confirm), the starter set,
// retire, the carrier registry. The Dialer picks from these numbers on its own (local presence); agents are given a
// home number silently when their Dialer + Text plan starts.
let sample = structuredClone(SAMPLE_BANK)
const when = at => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const pct = v => (v == null ? '—' : `${v}%`)
const dayOf = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const BUYABLE = ['buy', 'cap', 'wait', 'failed']

export function NumberBank() {
  const src = useAdmSource()
  const real = src === 'real'
  const note = useNote()
  const kept = useKept('adm-number-bank', loadBank, real)
  const [mock, setMock] = useState(sample)
  const d = real ? kept.data : mock
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState(null)        // 'buy' | 'starterset' | 'registry' | 'settings'
  const [openId, setOpenId] = useState(null)
  const [ask, setAsk] = useState(null)            // { title, sub, go, label }
  const [showRetired, setShowRetired] = useState(false)

  const { reload } = kept
  const refresh = useCallback(async () => {
    if (!real) { setMock({ ...sample }); return }
    await reload()
  }, [real, reload])

  const run = async (fn, ok) => {
    setBusy(true)
    try { const r = await fn(); await refresh(); if (ok) note(typeof ok === 'function' ? ok(r) : ok) } catch (e) { note.bad(e.message) }
    setBusy(false)
  }

  if (!d) return <><Head />{kept.error ? <PageError part onRetry={reload} /> : <LogoWait h={260} onRetry={reload} />}</>
  if (d.missing) return <><Head /><Empty title="Not set up yet" sub="The number bank starts once migration 322 is applied. Until then the Dialer calls from the Kinward line." /></>

  const s = d.settings
  const all = d.numbers || []
  const list = all.filter(n => showRetired || isLive(n))
  const bank = all.filter(inBank)
  const resting = bank.filter(n => statusOf(n)[0] === 'warn').length
  const openN = all.find(n => n.id === openId) || null
  const sfx = real ? '' : ' (sample)'
  const m = d.month || null
  const unused = unusedCount(all)

  return (
    <>
      <Head sample={!real}>
        <button type="button" className="tp-btn" onClick={() => setPanel('settings')}><Settings2 size={15} aria-hidden="true" />Settings</button>
        <button type="button" className="tp-btn" disabled={busy} onClick={() => setAsk({
          title: 'Sync the texting pool?', label: 'Sync',
          sub: 'Adds any bank number missing from the Ohvara Texts sender pool and turns on Area Code Geomatch and Sticky Sender at Twilio. No cost.',
          go: () => run(() => (real ? bankCall({ action: 'texting', apply: true }) : null),
            r => (real ? `${r?.in_pool ?? 0} numbers can text` : 'Texting pool synced (sample)')),
        })}><MessageSquare size={15} aria-hidden="true" />Texting pool</button>
        <button type="button" className="tp-btn" onClick={() => setPanel('registry')}><FileDown size={15} aria-hidden="true" />Carrier registry</button>
        <button type="button" className="tp-btn" onClick={() => setPanel('starterset')}><MapPin size={15} aria-hidden="true" />Starter set</button>
        <button type="button" className="tp-primary fx-accent" onClick={() => setPanel('buy')}><ShoppingCart size={15} aria-hidden="true" />Buy numbers</button>
      </Head>

      <ul className="nb-kpis" aria-label="Number bank at a glance">
        <li><b className="tp-num">{bank.length}</b><span>bank numbers</span></li>
        <li><b className="tp-money">{usd(monthlyCost(all, s.monthly_cents))}</b><span>a month</span></li>
        <li><b className="tp-num">{statesCovered(all)}<small>/50</small></b><span>states covered</span></li>
        <li><b className="tp-num">{bank.reduce((a, n) => a + (n.today || 0), 0)}</b><span>Dialer calls today</span></li>
        <li><b className="tp-num">{all.reduce((a, n) => a + (n.texts_today || 0), 0)}</b><span>texts today</span></li>
        <li className={resting ? 'is-warn' : ''}><b className="tp-num">{resting}</b><span>resting</span></li>
      </ul>

      <p className="dn-info nb-note"><MessageSquare size={15} aria-hidden="true" /><span>Texting pool: {textingWord(s.texting)}. Each lead gets one number for calls and texts.</span></p>
      {all.some(n => textsNear(n, s.sms_warn_per_day)) && <p className="adm-warn" role="status"><AlertTriangle size={15} aria-hidden="true" /><span>A number is near {s.sms_warn_per_day} texts today. Buy more numbers in that area so new leads spread out.</span></p>}
      {!s.buy_live && <p className="dn-info nb-note"><Info size={15} aria-hidden="true" /><span>Buying is off. Turn it on in Settings once Twilio is topped up. Search still works.</span></p>}
      {m && <p className="dn-info nb-note nb-month"><ShoppingCart size={15} aria-hidden="true" /><span>
        This month: <b className="tp-num">{m.bought || 0}</b> {m.bought === 1 ? 'number' : 'numbers'} bought{m.auto ? <> (<b className="tp-num">{m.auto}</b> for uploaded lists)</> : null}
        {' · '}<span className="tp-money">{usd(m.spent_cents || 0)}</span> of <span className="tp-money">{usd(m.cap_cents || 0)}</span> cap
        {' · '}auto-buy {s.buy_live ? 'on' : 'off'}
        {s.balance_cents != null && <>{' · '}Twilio <span className="tp-money">{usd(s.balance_cents)}</span></>}
      </span></p>}
      {m?.waiting > 0 && (m.spent_cents || 0) + s.monthly_cents > (m.cap_cents || 0) && <p className="adm-warn" role="status"><AlertTriangle size={15} aria-hidden="true" /><span>Cap reached: <b className="tp-num">{m.waiting}</b> {m.waiting === 1 ? 'number is' : 'numbers are'} waiting. Lists still text from the closest numbers we have. Raise the cap in Settings to buy them now.</span></p>}
      {s.balance_cents != null && s.balance_cents < s.low_balance_cents && <p className="adm-warn" role="status"><AlertTriangle size={15} aria-hidden="true" /><span>Twilio has <span className="tp-money">{usd(s.balance_cents)}</span>, under <span className="tp-money">{usd(s.low_balance_cents)}</span>. Numbers for uploaded lists wait until it’s topped up.</span></p>}
      {unused > 0 && <p className="dn-info nb-note"><Moon size={15} aria-hidden="true" /><span><b className="tp-num">{unused}</b> {unused === 1 ? 'number has' : 'numbers have'} had no calls or texts for {s.unused_days ?? 60} days (marked Unused below). Retire it if it isn’t needed; nothing is released on its own.</span></p>}
      {d.waiting_agents > 0 && <p className="adm-warn" role="status"><AlertTriangle size={15} aria-hidden="true" /><span><b className="tp-num">{d.waiting_agents}</b> {d.waiting_agents === 1 ? 'agent on the Dialer has' : 'agents on the Dialer have'} no home number yet. They call from the Kinward line until one is bought.</span></p>}

      {(d.suggestions || []).length > 0 && <>
        <h3 className="tm-h3">Suggested buys</h3>
        <ul className="tp-list tm-list">{d.suggestions.map(g => (
          <li key={g.id} className="fx-mrow">
            <span className="tp-grow"><b>{g.area_code ? `Area code ${g.area_code}` : g.state}{g.area_code && g.state ? ` · ${g.state}` : ''}</b>
              <small>{g.reason === 'home' ? `${g.agent || 'An agent'} is on the Dialer with no local number` : `${g.leads} uploaded leads${g.agent ? ` (${g.agent})` : ''}, no number there`} · <span className="tp-money">{usd(g.monthly_cents)}</span> a month</small></span>
            <Pair sm><button type="button" className="fx-pillbtn" disabled={busy || !s.buy_live} onClick={() => setAsk({
              title: `Buy 1 number in ${g.area_code ? `area code ${g.area_code}` : g.state}?`, label: 'Buy it',
              sub: `${usd(g.monthly_cents)} a month, billed by Twilio.`,
              go: () => run(() => (real ? bankCall({ action: 'buy', ...(g.area_code ? { area_code: g.area_code } : { state: g.state }), count: 1, expect_cents: g.monthly_cents, suggestion_id: g.id })
                : (sample = { ...sample, suggestions: sample.suggestions.filter(x => x.id !== g.id) })), `Number bought${sfx}`),
            })}><ShoppingCart size={13} aria-hidden="true" />Buy</button>
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => (real ? dismissSuggestion(g.id)
              : (sample = { ...sample, suggestions: sample.suggestions.filter(x => x.id !== g.id) })), `Dismissed${sfx}`)}><X size={13} aria-hidden="true" />Dismiss</button></Pair>
          </li>
        ))}</ul>
      </>}

      {(d.list_buys || []).length > 0 && <>
        <h3 className="tm-h3">Numbers for uploaded lists</h3>
        <ul className="tp-list tm-list">{d.list_buys.map(p => {
          const [tone, word] = planWord(p)
          const left = (p.items || []).filter(i => BUYABLE.includes(i.status))
          return (
            <li key={p.plan_id} className="fx-mrow nb-plan">
              <span className="tp-grow"><b>{p.list}</b>
                <small>{p.agent || 'An agent'} · <span className="tp-num">{p.leads}</span> leads · {when(p.created_at)}{p.start_day ? ` · texts from ${dayOf(p.start_day)} 9 AM${p.start_held ? ' (waited a morning)' : ''}` : ''}</small>
                <small>{p.count ? <><span className="tp-num">{p.count}</span> to buy · <span className="tp-money">{usd(p.monthly_cents)}</span> a month</> : 'Covered by numbers we have'}
                  {p.bought ? <> · <span className="tp-num">{p.bought}</span> bought (<span className="tp-money">{usd(p.spent_cents)}</span>/mo)</> : null} · top area codes hold {p.covered_pct}% of its leads</small>
                <span className="nb-items">{(p.items || []).map(i => <span key={i.key} className={`nb-item is-${i.status}`}>{itemLabel(i)} · {ITEM_WORD[i.status] || i.status}</span>)}</span>
              </span>
              <Chip tone={tone}>{word}</Chip>
              {left.length > 0 && !['pending', 'buying'].includes(p.status) && <button type="button" className="fx-pillbtn" disabled={busy || !s.buy_live}
                title={s.buy_live ? undefined : 'Turn buying on in Settings first'} onClick={() => setAsk({
                  title: `Buy the numbers for "${p.list}" now?`, label: 'Buy now',
                  sub: `Up to ${left.length} ${left.length === 1 ? 'number' : 'numbers'}, ${usd(left.length * s.monthly_cents)} a month at Twilio, within this month’s cap and only with ${usd(s.low_balance_cents)}+ on Twilio.`,
                  go: () => run(() => (real ? bankCall({ action: 'list_buy', plan_id: p.plan_id }) : null), r => (real ? `${r?.bought ?? 0} bought` : 'Bought (sample)')),
                })}><ShoppingCart size={13} aria-hidden="true" />Buy now</button>}
            </li>
          )
        })}</ul>
      </>}

      <div className="tm-row nb-listhead">
        <h3 className="tm-h3 tp-grow">Every number we own</h3>
        <label className="nb-check"><input type="checkbox" checked={showRetired} onChange={e => setShowRetired(e.target.checked)} />Show retired</label>
      </div>
      {list.length === 0 ? <Empty title="No numbers yet" sub="Buy numbers or the starter set. The Dialer starts using them at once." /> : (
        <div className="tm-scroll">
          <table className="tm-stats nb-table">
            <thead><tr>
              <th scope="col">Number</th><th scope="col">Area · state</th><th scope="col">Assigned to</th><th scope="col">Calls today</th>
              <th scope="col">Calls this week</th><th scope="col">Answer rate</th><th scope="col">Texts today</th><th scope="col">Texts this week</th>
              <th scope="col">Texting</th><th scope="col">Status</th><th scope="col">Carriers</th>
            </tr></thead>
            <tbody>{list.map(n => {
              const [tone, word] = statusOf(n)
              const full = n.pool === 'bank' && n.today >= s.daily_cap
              return (
                <tr key={n.id} className={n.status === 'retired' ? 'is-off' : ''}>
                  <th scope="row"><button type="button" className="nb-open" onClick={() => setOpenId(n.id)}>{shownPhone(n.phone)}</button></th>
                  <td className="tm-mono">{n.area_code} · {n.state || '—'}</td>
                  <td>{assignedWord(n)}</td>
                  <td className="tm-mono">{n.today}{n.pool === 'bank' && <small className="tp-sub">/{s.daily_cap}</small>}{full && <small className="nb-full"> full</small>}</td>
                  <td className="tm-mono">{n.week}</td>
                  <td className="tm-mono">{pct(answerRate(n))}</td>
                  <td className="tm-mono">{n.texts_today ?? 0}{textsNear(n, s.sms_warn_per_day) && <small className="nb-full"> near limit</small>}</td>
                  <td className="tm-mono">{n.texts_week ?? 0}</td>
                  <td>{n.sms_pool ? <Chip tone="green">In pool</Chip> : <Chip tone={n.sms_pool_error ? 'warn' : 'mute'}>{n.sms_pool_error ? 'Not added' : 'Calls only'}</Chip>}</td>
                  <td><span className="nb-chips tp-row"><Chip tone={tone}>{word}</Chip>{n.unused && <Chip tone="warn">Unused {s.unused_days ?? 60}d</Chip>}</span></td>
                  <td><label className="nb-check"><input type="checkbox" checked={!!n.carrier_registered} disabled={busy || n.status === 'retired'}
                    aria-label={`${shownPhone(n.phone)} registered with carriers`}
                    onChange={e => run(() => (real ? setBankNumber(n.id, { carrier: e.target.checked })
                      : (sample = { ...sample, numbers: sample.numbers.map(x => (x.id === n.id ? { ...x, carrier_registered: e.target.checked } : x)) })),
                    e.target.checked ? `Marked registered${sfx}` : `Unmarked${sfx}`)} />Registered</label></td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      )}

      {(d.log || []).length > 0 && <>
        <h3 className="tm-h3">Buys, retires and changes</h3>
        <ul className="nb-log">{d.log.slice(0, 12).map((g, i) => (
          <li key={i}><span className="tm-mono">{when(g.at)}</span><b>{LOG_WORD[g.action] || g.action}</b>
            <span>{g.phone ? shownPhone(g.phone) : ''}{g.detail?.list ? ` "${g.detail.list}"` : ''}{g.action === 'list_plan' ? ` · ${g.detail?.count ?? 0} to buy` : ''}{g.agent ? ` · ${g.agent}` : ''}{g.cost_cents != null ? <> · <span className="tp-money">{usd(g.cost_cents)}</span>/mo</> : ''}{g.by ? ` · by ${g.by}` : ''}</span></li>
        ))}</ul>
      </>}

      <NumberDrawer key={`${openId}:${openN?.state || ''}`} n={openN} s={s} busy={busy} real={real} onClose={() => setOpenId(null)} run={run} setAsk={setAsk}
        patch={fn => { sample = { ...sample, numbers: sample.numbers.map(x => (x.id === openN.id ? fn(x) : x)) } }} />
      <BuyDrawer open={panel === 'buy'} onClose={() => setPanel(null)} s={s} real={real} busy={busy} setAsk={setAsk} run={run}
        addSample={phones => { sample = { ...sample, numbers: [...sample.numbers, ...phones.map((p, i) => ({ id: `b${Date.now()}${i}`, phone: p.phone, area_code: p.phone.slice(2, 5), state: p.region, pool: 'bank', status: 'active', active: true, caller_name: 'KINWARD PROTECT', registration: { profile: 'done', shaken: 'done', cnam: 'done' }, carrier_registered: false, monthly_cents: s.monthly_cents, assigned: { kind: 'pool' }, today: 0, week: 0, answered7: 0, finished7: 0 }))] } }} />
      <StarterDrawer open={panel === 'starterset'} onClose={() => setPanel(null)} s={s} numbers={all} real={real} busy={busy} setBusy={setBusy} setAsk={setAsk} refresh={refresh} note={note} />
      <RegistryDrawer key={`r-${panel === 'registry'}`} open={panel === 'registry'} onClose={() => setPanel(null)} s={s} numbers={all} real={real} busy={busy} run={run}
        saveSample={reg => { sample = { ...sample, settings: { ...sample.settings, registry: reg } } }} />
      <SettingsDrawer key={`s-${panel === 'settings'}`} open={panel === 'settings'} onClose={() => setPanel(null)} s={s} real={real} busy={busy} run={run}
        saveSample={p => { sample = { ...sample, settings: { ...sample.settings, ...p } } }} />

      <Drawer open={!!ask} center onClose={() => setAsk(null)} title={ask?.title || ''} sub={ask?.sub || ''}
        footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => { const go = ask.go; setAsk(null); go() }}>{ask?.label || 'Confirm'}</button>
          <button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(null)}>Cancel</button></>}>
        {ask?.body || null}
      </Drawer>
    </>
  )
}

function Head({ sample = false, children = null }) {
  return (
    <header className="fx-form-h dn-head">
      <div className="tp-row tp-wrap"><h2>Number bank</h2>{sample && <SampleTag>Sample</SampleTag>}{children && <span className="dn-head-acts">{children}</span>}</div>
      <p>Local numbers the Dialer calls from and texts go out from. Each lead gets a number in their area code (else their state) and keeps that one number for calls and texts. Calls stop at the daily cap per number; texts have no cap. Agents are given a home number on their own and never see this page.</p>
    </header>
  )
}

function NumberDrawer({ n, s, busy, real, onClose, run, setAsk, patch }) {
  const [state, setState] = useState(n?.state || '')
  if (!n) return <Drawer open={false} onClose={onClose} title="" />
  const [tone, word] = statusOf(n)
  const [rtone, rword] = registrationWord(n.registration)
  const resting = tone === 'warn'
  const bankN = n.pool === 'bank'
  const sfx = real ? '' : ' (sample)'
  return (
    <Drawer open onClose={onClose} title={shownPhone(n.phone)} sub={`${n.area_code} · ${n.state || 'state not set'} · ${assignedWord(n)} · shows ${n.caller_name || 'KINWARD PROTECT'}`}>
      <div className="dn-detail">
        <div className="tp-row nb-chips"><Chip tone={tone}>{word}</Chip><Chip tone={rtone}>{rword}</Chip>{n.carrier_registered && <Chip tone="green">Carriers</Chip>}</div>
        {n.rest_reason && resting && <p className="dn-info"><Moon size={15} aria-hidden="true" /><span>{n.rest_reason}. It may have been marked as spam; it rests so it can recover.</span></p>}
        <dl className="nb-facts">
          <div><dt>Calls today</dt><dd className="tm-mono">{n.today}{bankN ? ` of ${s.daily_cap}` : ''}</dd></div>
          <div><dt>Calls this week</dt><dd className="tm-mono">{n.week}</dd></div>
          <div><dt>Answer rate, 7 days</dt><dd className="tm-mono">{pct(answerRate(n))}</dd></div>
          <div><dt>Texts today</dt><dd className="tm-mono">{n.texts_today ?? 0}</dd></div>
          <div><dt>Texts this week</dt><dd className="tm-mono">{n.texts_week ?? 0}</dd></div>
          <div><dt>Can text</dt><dd>{n.sms_pool ? 'Yes, in the Ohvara Texts pool' : (n.sms_pool_error ? `No: ${n.sms_pool_error}` : 'No')}</dd></div>
          <div><dt>Leads who know it</dt><dd className="tm-mono">{n.sticky ?? 0}</dd></div>
          {n.monthly_cents != null && <div><dt>Cost</dt><dd><span className="tp-money">{usd(n.monthly_cents)}</span> a month</dd></div>}
        </dl>
        {n.status !== 'retired' && <>
          <div className="nb-state">
            <Field label="State" hint="Used when no number has the lead’s area code"><input value={state} maxLength={2} className="tp-num" onChange={e => setState(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} /></Field>
            <button type="button" className="tp-btn" disabled={busy || state.length !== 2 || state === n.state}
              onClick={() => run(() => (real ? setBankNumber(n.id, { state }) : patch(x => ({ ...x, state }))), `State saved${sfx}`)}>Save state</button>
          </div>
          <h3 className="fx-h3">Registration</h3>
          <ul className="nb-reg">{['profile', 'shaken', 'voice_integrity', 'cnam', 'branded'].map(k => (
            <li key={k}><span>{{ profile: 'Business profile', shaken: 'SHAKEN/STIR (A)', voice_integrity: 'Voice Integrity', cnam: 'Caller name (CNAM)', branded: 'Branded calling' }[k]}</span>
              <small className="tm-mono">{(n.registration || {})[k] || '—'}</small></li>
          ))}</ul>
          <div className="tm-row nb-acts">
            {bankN && n.twilio !== false && <button type="button" className="tp-btn" disabled={busy}
              onClick={() => run(() => (real ? bankCall({ action: 'register', number_id: n.id }) : null), `Registration run${sfx}`)}><RefreshCw size={15} aria-hidden="true" />Register again</button>}
            {bankN && (resting
              ? <button type="button" className="tp-btn" disabled={busy} onClick={() => run(() => (real ? setBankNumber(n.id, { status: 'active' }) : patch(x => ({ ...x, status: 'active', rest_until: null, rest_reason: null }))), `Back on${sfx}`)}><Sun size={15} aria-hidden="true" />End the rest</button>
              : <button type="button" className="tp-btn" disabled={busy} onClick={() => run(() => (real ? setBankNumber(n.id, { status: 'resting' }) : patch(x => ({ ...x, status: 'resting', rest_until: new Date(Date.now() + s.rest_days * 864e5).toISOString(), rest_reason: 'Rested by an admin' }))), `Resting for ${s.rest_days} days${sfx}`)}><Moon size={15} aria-hidden="true" />Rest {s.rest_days} days</button>)}
            {bankN && <button type="button" className="tp-btn nb-danger" disabled={busy} onClick={() => setAsk({
              title: `Retire ${shownPhone(n.phone)}?`, label: 'Retire it',
              sub: 'Twilio releases the number and the monthly cost stops. Calls to it stop reaching anyone. If an agent holds it, they get another one on their own.',
              go: () => { onClose(); run(() => (real ? bankCall({ action: 'retire', number_id: n.id, confirm: true }) : patch(x => ({ ...x, status: 'retired', active: false }))), `Retired${sfx}`) },
            })}><Trash2 size={15} aria-hidden="true" />Retire</button>}
          </div>
        </>}
      </div>
    </Drawer>
  )
}

function BuyDrawer({ open, onClose, s, real, busy, setAsk, run, addSample }) {
  const [by, setBy] = useState('area')
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null)
  const [pick, setPick] = useState([])
  const [price, setPrice] = useState(s.monthly_cents)
  const [looking, setLooking] = useState(false)
  const valid = by === 'area' ? /^[2-9][0-9]{2}$/.test(q) : /^[A-Z]{2}$/.test(q)
  const look = async () => {
    setLooking(true); setPick([])
    try {
      if (real) {
        const r = await bankCall({ action: 'search', ...(by === 'area' ? { area_code: q } : { state: q }), limit: 10 })
        setFound(r.numbers); setPrice(r.monthly_cents)
      } else {
        const ac = by === 'area' ? q : '737'
        setFound(Array.from({ length: 6 }, (_, i) => ({ phone: `+1${ac}555${String(201 + i).padStart(4, '0')}`, locality: 'Sample City', region: by === 'area' ? 'TX' : q })))
      }
    } catch (e) { setFound([]); setPrice(s.monthly_cents); setAsk({ title: 'Search failed', sub: e.message, label: 'OK', go: () => {} }) }
    setLooking(false)
  }
  const total = pick.length * price
  const buy = () => setAsk({
    title: `Buy ${pick.length} ${pick.length === 1 ? 'number' : 'numbers'}?`, label: `Buy for ${usd(total)} a month`,
    sub: `${pick.map(shownPhone).join(', ')}. ${usd(price)} each a month, billed by Twilio. Each is registered for SHAKEN/STIR and shows KINWARD PROTECT.`,
    go: () => run(async () => {
      if (!real) { addSample(found.filter(f => pick.includes(f.phone))); return { bought: pick } }
      return bankCall({ action: 'buy', phones: pick, expect_cents: total })
    }, r => `${(r?.bought || []).length} bought${real ? '' : ' (sample)'}${r?.failed?.length ? `, ${r.failed.length} failed` : ''}`),
  })
  return (
    <Drawer open={open} onClose={onClose} title="Buy numbers" sub="Search Twilio by area code or state. The cost shows before anything is bought.">
      <div className="dn-detail">
        <div className="nb-search">
          <Seg label="Search by" value={by} onChange={v => { setBy(v); setQ(''); setFound(null) }} options={[{ key: 'area', label: 'Area code' }, { key: 'state', label: 'State' }]} />
          <input className="tp-num" aria-label={by === 'area' ? 'Area code' : 'State'} placeholder={by === 'area' ? '214' : 'TX'} maxLength={by === 'area' ? 3 : 2} value={q}
            onChange={e => setQ(by === 'area' ? e.target.value.replace(/\D/g, '') : e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
            onKeyDown={e => { if (e.key === 'Enter' && valid) look() }} />
          <button type="button" className="tp-btn" disabled={!valid || looking} onClick={look}><Search size={15} aria-hidden="true" />{looking ? 'Searching…' : 'Search'}</button>
        </div>
        {found && (found.length === 0 ? <p className="tp-sub">Nothing there right now. Try a nearby area code or the state.</p> : <>
          <p className="tp-sub">Pick up to {MAX_PER_BUY}. <span className="tp-money">{usd(price)}</span> each a month.</p>
          <ul className="nb-found">{found.map(f => {
            const on = pick.includes(f.phone)
            return (
              <li key={f.phone}><label className="nb-check"><input type="checkbox" checked={on} disabled={!on && pick.length >= MAX_PER_BUY}
                onChange={() => setPick(on ? pick.filter(x => x !== f.phone) : [...pick, f.phone])} />
                <b className="tm-mono">{shownPhone(f.phone)}</b><small>{[f.locality, f.region].filter(Boolean).join(', ')}</small></label></li>
            )
          })}</ul>
        </>)}
        <div className="nb-total">
          <span><b className="tp-num">{pick.length}</b> {pick.length === 1 ? 'number' : 'numbers'} · <b className="tp-money">{usd(total)}</b> a month</span>
          <button type="button" className="tp-primary fx-accent" disabled={busy || !pick.length || !s.buy_live} onClick={buy}><ShoppingCart size={15} aria-hidden="true" />Buy</button>
        </div>
        {!s.buy_live && <p className="dn-info"><Info size={15} aria-hidden="true" /><span>Buying is off. Turn it on in Settings first.</span></p>}
      </div>
    </Drawer>
  )
}

function StarterDrawer({ open, onClose, s, numbers, real, busy, setBusy, setAsk, refresh, note }) {
  const plan = useMemo(() => starterPlan(numbers, s.per_state, s.monthly_cents), [numbers, s.per_state, s.monthly_cents])
  const [progress, setProgress] = useState(null)
  const go = async () => {
    const batches = buyBatches(plan)
    let bought = 0
    setBusy(true)
    try {
      for (let i = 0; i < batches.length; i++) {
        const b = batches[i]
        setProgress(`Buying ${b.state} (${i + 1} of ${batches.length})…`)
        if (real) {
          const r = await bankCall({ action: 'buy', state: b.state, count: b.count, expect_cents: b.count * s.monthly_cents })
          bought += (r.bought || []).length
        } else bought += b.count
      }
      note(`${bought} numbers bought${real ? '' : ' (sample, nothing saved)'}`)
    } catch (e) {
      note.bad(e.code === 'confirm_cost' ? `Twilio’s price changed to ${usd(e.monthly_cents)} a number. ${bought} bought; check the new total and confirm again.` : `${bought} bought, then: ${e.message}`)
    }
    setProgress(null); setBusy(false); await refresh()
  }
  return (
    <Drawer open={open} onClose={onClose} title="Starter set" sub={`${s.per_state} numbers in every state, counting the ones we have`}>
      <div className="dn-detail">
        <div className="nb-total nb-starter">
          <span><b className="tp-num">{plan.count}</b> numbers in <b className="tp-num">{plan.states}</b> states · <b className="tp-money">{usd(plan.monthly_cents)}</b> a month</span>
          <button type="button" className="tp-primary fx-accent" disabled={busy || !plan.count || !s.buy_live} onClick={() => setAsk({
            title: `Buy the starter set: ${plan.count} numbers?`, label: `Buy ${plan.count} for ${usd(plan.monthly_cents)} a month`,
            sub: `${s.per_state} in each of ${plan.states} states at ${usd(s.monthly_cents)} each a month, billed by Twilio (${usd(plan.monthly_cents)} a month in all). Bought one state at a time; you can close this page and it keeps going until it’s done or Twilio says no.`,
            go,
          })}><ShoppingCart size={15} aria-hidden="true" />Buy starter set</button>
        </div>
        {progress && <p className="tp-sub" role="status">{progress}</p>}
        {!s.buy_live && <p className="dn-info"><Info size={15} aria-hidden="true" /><span>Buying is off. Turn it on in Settings once Twilio is topped up.</span></p>}
        {plan.count > 0 && <ul className="nb-states" aria-label="Numbers to buy per state">{plan.rows.map(r => <li key={r.state}><b className="tm-mono">{r.state}</b><small>{r.need}</small></li>)}</ul>}
      </div>
    </Drawer>
  )
}

function RegistryDrawer({ open, onClose, s, numbers, real, busy, run, saveSample }) {
  const [reg, setReg] = useState(s.registry || {})
  const live = numbers.filter(isLive)
  const done = live.filter(n => n.carrier_registered).length
  const dirty = JSON.stringify(reg) !== JSON.stringify(s.registry || {})
  const download = () => {
    const blob = new Blob([carrierCsv(numbers, reg, s.daily_cap)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `kinward-numbers-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <Drawer open={open} onClose={onClose} title="Carrier registry" sub={`${done} of ${live.length} numbers registered with the carriers`}>
      <div className="dn-detail">
        <ol className="dn-steps">{REGISTRY_STEPS.map(([t, x]) => <li key={t}><b>{t}</b><small>{x}</small></li>)}</ol>
        <div className="nb-regform">{REGISTRY_FIELDS.map(([k, label]) => (
          <Field key={k} label={label}><input value={reg[k] || ''} maxLength={k === 'call_purpose' ? 200 : 120} onChange={e => setReg({ ...reg, [k]: e.target.value })} /></Field>
        ))}</div>
        <div className="tm-row nb-acts">
          <button type="button" className="tp-btn" disabled={busy || !dirty} onClick={() => run(() => (real ? saveBankSettings({ registry: reg }) : saveSample(reg)), real ? 'Details saved' : 'Details saved (sample)')}>Save details</button>
          <button type="button" className="tp-primary fx-accent" disabled={!live.length} onClick={download}><FileDown size={15} aria-hidden="true" />Download CSV</button>
        </div>
      </div>
    </Drawer>
  )
}

function SettingsDrawer({ open, onClose, s, real, busy, run, saveSample }) {
  const [f, setF] = useState(s)
  const num = k => String(f[k] ?? '')
  const setNum = k => e => setF({ ...f, [k]: Number(e.target.value.replace(/\D/g, '')) || 0 })
  const keys = ['daily_cap', 'rest_days', 'rest_drop_pct', 'per_state', 'buy_live', 'suggest_live', 'suggest_min_leads', 'sms_warn_per_day', 'cap_cents', 'unused_days']
  const dirty = keys.some(k => f[k] !== s[k])
  const save = () => run(() => {
    const p = Object.fromEntries(keys.map(k => [k, f[k]]))
    return real ? saveBankSettings(p) : saveSample(p)
  }, real ? 'Settings saved' : 'Settings saved (sample)')
  return (
    <Drawer open={open} onClose={onClose} title="Number bank settings" sub="How hard each number works, when one rests, and buying">
      <div className="dn-detail">
        <div className="nb-settings">
          <Field label="Calls a day per number" hint="Then the Dialer moves to the next match"><input className="tp-num" inputMode="numeric" value={num('daily_cap')} onChange={setNum('daily_cap')} /></Field>
          <Field label="Rest for (days)" hint="When a number’s answer rate falls sharply"><input className="tp-num" inputMode="numeric" value={num('rest_days')} onChange={setNum('rest_days')} /></Field>
          <Field label="Falls sharply = drops by (%)" hint="Against its own usual rate"><input className="tp-num" inputMode="numeric" value={num('rest_drop_pct')} onChange={setNum('rest_drop_pct')} /></Field>
          <Field label="Starter set: numbers a state"><input className="tp-num" inputMode="numeric" value={num('per_state')} onChange={setNum('per_state')} /></Field>
          <Field label="Warn at texts a day per number" hint="Not a cap. Add numbers in that area when one gets close"><input className="tp-num" inputMode="numeric" value={num('sms_warn_per_day')} onChange={setNum('sms_warn_per_day')} /></Field>
          <Field label="Monthly cap ($)" hint="Numbers bought for uploaded lists stop here each month. Buys by hand count too"><input className="tp-money" inputMode="numeric" value={String(Math.round((f.cap_cents ?? 0) / 100))} onChange={e => setF({ ...f, cap_cents: (Number(e.target.value.replace(/\D/g, '')) || 0) * 100 })} /></Field>
          <Field label="Flag unused after (days)" hint="No calls or texts. Flagged only, never released"><input className="tp-num" inputMode="numeric" value={num('unused_days')} onChange={setNum('unused_days')} /></Field>
        </div>
        <div className="tp-row nb-switch"><span className="tp-grow"><b>Buying on</b><small>Turn on after topping up Twilio. Uploaded lists then buy their local numbers on their own, within the monthly cap, and only with {usd(f.low_balance_cents ?? 2000)}+ on Twilio. Buys by hand still show the cost and ask first.</small></span>
          <Switch on={!!f.buy_live} label="Buying on" onChange={v => setF({ ...f, buy_live: v })} /></div>
        <div className="tp-row nb-switch"><span className="tp-grow"><b>Suggest numbers from leads</b><small>When an agent uploads {f.suggest_min_leads}+ leads in an area code we don’t cover, it goes on Suggested buys. You approve each.</small></span>
          <Switch on={!!f.suggest_live} label="Suggest numbers from leads" onChange={v => setF({ ...f, suggest_live: v })} /></div>
        {f.suggest_live && <Field label="Leads before suggesting"><input className="tp-num" inputMode="numeric" value={num('suggest_min_leads')} onChange={setNum('suggest_min_leads')} /></Field>}
        <button type="button" className="tp-primary fx-accent fx-self" disabled={busy || !dirty} onClick={save}>Save settings</button>
      </div>
    </Drawer>
  )
}
