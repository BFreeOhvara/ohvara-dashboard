import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { Avatar, Seg, SampleTag } from '../../template/kit'
import { usd } from '../../template/motion'
import { PRICES, servicingOnlyPrice } from '../../lib/priceBook.js'
import { useAdmSource } from '../data'
import { ap } from '../paths'
import './va1116.css'

// P1116 — Revenue › VA time: for a month, each agent with Servicing (or VA time on their clients): clients, VA minutes,
// what those minutes cost at each VA's own hourly pay, what Servicing brings in, and the difference. Open an agent for
// minutes per client. Real: admin_va_minutes (migration 295; minutes = VA live time on calls; texts aren't timed).
// Used later to check the $499 / +$299 servicing prices against what servicing really costs.

const money = usd()
const mins = n => (n >= 60 ? `${Math.floor(n / 60)}h ${String(n % 60).padStart(2, '0')}m` : `${n}m`)
const monthStart = (back = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - back, 1).toISOString().slice(0, 10) }
const MONTHS = [{ key: '0', label: 'This month' }, { key: '1', label: 'Last month' }]

// Sample rows (the /preview admin): three servicing agents, the price book's servicing price, $16 an hour VA pay.
const SAMPLE_RATE = 1600
const sampleRow = (agent_id, name, clients, by) => {
  const minutes = by.reduce((t, c) => t + c[1], 0)
  const cost = Math.round(minutes * SAMPLE_RATE / 60)
  const svc = Math.round(servicingOnlyPrice(clients) * 100)
  return { agent_id, name, servicing: true, clients, minutes, va_cost_cents: cost, servicing_cents: svc, profit_cents: svc - cost,
    by_client: by.map(([client, m], i) => ({ id: `${agent_id}-${i}`, client, minutes: m, cost_cents: Math.round(m * SAMPLE_RATE / 60) })) }
}
const SAMPLE = [
  sampleRow('ag-dana', 'Dana Walker', 64, [['Luis Ortega', 48], ['Carla Jensen', 31], ['Mae Thompson', 22], ['Rosa Diaz', 14]]),
  sampleRow('ag-sofia', 'Sofia Alvarez', 142, [['Henry Cole', 66], ['Ivy Ross', 52], ['Nate Price', 40], ['Owen Hall', 35], ['Paula Gray', 18]]),
  sampleRow('ag-tasha', 'Tasha Greene', 38, [['Ruth Banks', 12], ['Sam Lowe', 9]]),
]

function useVaMinutes(real, month) {
  // The month a result belongs to: loading = no result yet for the month on screen (no setState in the effect body).
  const [v, setV] = useState({ month: null, error: '', rows: [] })
  useEffect(() => {
    if (!real) return undefined
    let live = true
    supabase.rpc('admin_va_minutes', { p_month: month }).then(({ data, error }) => {
      if (!live) return
      setV({ month, rows: data?.agents || [],
        error: error ? (/admin_va_minutes/.test(error.message || '') ? 'This view goes live once migration 295 is applied.' : error.message) : '' })
    })
    return () => { live = false }
  }, [real, month])
  if (!real) return { loading: false, error: '', rows: SAMPLE }
  return v.month === month ? { loading: false, error: v.error, rows: v.rows } : { loading: true, error: '', rows: [] }
}

export function VaMinutes() {
  const real = useAdmSource() === 'real'
  const [back, setBack] = useState('0')
  const { loading, error, rows } = useVaMinutes(real, monthStart(Number(back)))
  const [open, setOpen] = useState(null)
  const tot = rows.reduce((t, r) => ({ clients: t.clients + (r.clients || 0), minutes: t.minutes + r.minutes, cost: t.cost + r.va_cost_cents, svc: t.svc + r.servicing_cents }), { clients: 0, minutes: 0, cost: 0, svc: 0 })
  return (
    <div className="va1116">
      <header className="va1116-h">
        <span className="tp-grow"><b>VA time per client</b><small>Servicing is {money(PRICES.servicingOnly)} up to {PRICES.servicingBase} clients, then {money(PRICES.servicingStepPrice)} per {PRICES.servicingStep}. VA cost is each VA's hourly pay on their call minutes. <SampleTag>Sample</SampleTag></small></span>
        <Seg label="Month" value={back} onChange={setBack} options={MONTHS} />
      </header>
      <dl className="va1116-tot" aria-label="Totals">
        <div><dt>Servicing clients</dt><dd className="tp-num">{tot.clients}</dd></div>
        <div><dt>VA minutes</dt><dd className="tp-num">{mins(tot.minutes)}</dd></div>
        <div><dt>VA cost</dt><dd className="tp-money">{money(tot.cost / 100)}</dd></div>
        <div><dt>Servicing profit</dt><dd className={`tp-money${tot.svc - tot.cost < 0 ? ' is-neg' : ''}`}>{money((tot.svc - tot.cost) / 100)}</dd></div>
      </dl>
      {error && <p className="pr-err" role="alert">{error}</p>}
      <section className="fx-tile adm-table va1116-t" aria-label="VA time by agent" aria-busy={loading}>
        <div className="adm-tr adm-th" aria-hidden="true"><span>Agent</span><span>Clients</span><span>VA minutes</span><span>VA cost</span><span>Servicing</span><span>Profit</span></div>
        {!loading && !rows.length && <p className="fx-calm va1116-none">No servicing agents and no VA call time this month.</p>}
        {rows.map((r, i) => (
          <div key={r.agent_id} className="va1116-row" style={{ '--i': i }}>
            <button type="button" className="adm-tr is-click" aria-expanded={open === r.agent_id} onClick={() => setOpen(o => (o === r.agent_id ? null : r.agent_id))}>
              <span className="adm-who"><Avatar name={r.name} /><span className="tp-grow"><b>{r.name}</b><small>{r.servicing ? 'Servicing' : 'No Servicing'}</small></span></span>
              <span className="adm-cell"><b className="tp-num">{r.clients}</b></span>
              <span className="adm-cell"><b className="tp-num">{mins(r.minutes)}</b><small>{r.clients ? `${(r.minutes / r.clients).toFixed(1)} min a client` : ''}</small></span>
              <span className="adm-cell"><b className="tp-money">{money(r.va_cost_cents / 100)}</b></span>
              <span className="adm-cell"><b className="tp-money">{money(r.servicing_cents / 100)}</b></span>
              <span className="adm-cell"><b className={`tp-money${r.profit_cents < 0 ? ' is-neg' : ''}`}>{money(r.profit_cents / 100)}</b></span>
            </button>
            {open === r.agent_id && (
              <ul className="va1116-clients" aria-label={`${r.name}: minutes per client`}>
                {r.by_client.length ? r.by_client.map(c => (
                  <li key={c.id}><span className="tp-grow">{c.client}</span><b className="tp-num">{mins(c.minutes)}</b><small className="tp-money">{money(c.cost_cents / 100)}</small></li>
                )) : <li className="fx-calm">No VA call time on {r.name.split(' ')[0]}'s clients this month.</li>}
                <li className="va1116-open"><Link to={ap('agents', r.agent_id)} className="tp-link">Open {r.name.split(' ')[0]}</Link></li>
              </ul>
            )}
          </div>
        ))}
      </section>
    </div>
  )
}
