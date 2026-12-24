import { useMemo, useState } from 'react'
import { PauseCircle, PlayCircle, Ban } from 'lucide-react'
import { isHiccup } from '../../lib/keep.js'
import { useKept } from '../../hooks/useKept'
import { PageError } from '../../components/shared/PageError'
import { LogoWait } from '../../components/shared/Loader'
import { AGENCY as api } from '../../hooks/agencyReal'
import { money, day, STATUS, lineText } from '../../lib/agency1131'
import { useAdmSource } from '../data'
import { Chip, Drawer, Empty, Field, useNote } from '../../template/kit'
import '../../template/team1120.css'
import '../../template/agency1131.css'

// P1131 — admin Agencies: every agent-run team (owner, NPN, size, roster, status, what the owner pays for, money in the
// last 30 days, declined charges) with Pause / Resume / Remove, and the agency price column (agency_settings). Agencies
// need no approval: an agent's team is on once the $299 is paid. Real data only.
const PRICE_FIELDS = [
  ['plan_cents', 'Team fee (agency owner), a month'],
  ['leads_monthly_cents', 'Fresh leads, a month'], ['setup_fee_cents', 'Fresh leads setup'],
  ['servicing_cents', 'Servicing, a month (100 clients)'], ['servicing_step_cents', 'Servicing, each extra 100 clients'],
  ['dialer_cents', 'Dialer + Text campaign, a week'],
]
const SIZE = { '1-5': '1-5', '6-15': '6-15', '16-50': '16-50', '50+': '50+' }

export function AdminAgencies() {
  const src = useAdmSource()
  const note = useNote()
  // P1236: kept for this admin; what they're typing (typed) is never replaced by a quiet refresh.
  const kept = useKept('adm-agencies', api.admin, src === 'real')
  const d = kept.data || (kept.error ? { error: kept.error } : null)
  const [typed, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(null)   // { team, action }
  const base = useMemo(() => Object.fromEntries(PRICE_FIELDS.map(([k]) => [k, String((kept.data?.settings?.[k] ?? 0) / 100)])), [kept.data])
  const draft = typed || base
  const load = () => kept.reload().then(() => setDraft(null))
  const run = async (fn, ok) => {
    setBusy(true)
    try { await fn(); await load(); note(ok) } catch (e) { note.bad(e.message) }
    setBusy(false)
  }
  if (src !== 'real') return <Empty title="Real data only" sub="Agencies show on the real admin side." />
  if (!d) return <LogoWait h={260} onRetry={kept.reload} />
  if (isHiccup(d.error)) return <PageError part onRetry={kept.reload} />
  if (d.error) return <Empty title="Not set up yet" sub="Agencies start once migrations 308 and 309 are applied." />
  const savePrices = () => {
    const p = {}
    for (const [k] of PRICE_FIELDS) {
      const v = Number(draft[k])
      if (!(v >= 0 && v <= 10000)) { note('Prices are $0 to $10,000.'); return }
      p[k] = Math.round(v * 100)
    }
    run(() => api.saveSettings(p), 'Agency prices saved. Monthly prices change at each agent’s next bill')
  }
  const list = d.agencies || []
  const words = { pause: ['Pause', 'Their team turns off now: tools locked, agents to public prices at their next bill, nothing the owner paid for continues, no $299 bills. Resume bills a new month.'],
    resume: ['Resume', 'A new $299 month is charged to the owner now; the team turns on when it’s paid.'],
    remove: ['Remove', 'Turns the team off for good. Agents go to public prices at their next bill; the owner can’t start it again himself.'] }
  return (
    <>
      <header className="fx-form-h"><h2>Agencies</h2><p>Teams agents run themselves on the Agency plan. No approval step: a team is on once its $299 is paid. Pause or remove any of them here.</p></header>
      {list.length === 0 ? <Empty title="No agencies yet" sub="Agents start one from Billing (Build your own team)." /> : (
        <div className="tm-scroll">
          <table className="tm-stats ag-admin">
            <thead><tr><th scope="col">Agency</th><th scope="col">Owner</th><th scope="col">Status</th><th scope="col">Agents</th><th scope="col">Owner pays for</th><th scope="col">Paid, 30 days</th><th scope="col"><span className="ag-vh">Actions</span></th></tr></thead>
            <tbody>{list.map(a => {
              const [tone, word] = STATUS[a.status] || STATUS.ended
              return (
                <tr key={a.id}>
                  <th scope="row">{a.name}<small className="ag-joined">NPN <span className="tm-mono">{a.npn || '–'}</span> · about {SIZE[a.size] || '?'} agents</small></th>
                  <td>{a.owner}<small className="ag-joined">{a.owner_email}</small></td>
                  <td><Chip tone={tone}>{word}</Chip>{a.failed > 0 && <small className="ag-joined">{a.failed} declined</small>}<small className="ag-joined">{a.status === 'active' || a.status === 'canceling' ? `To ${day(a.period_end)}` : a.ended_at ? `Since ${day(a.ended_at)}` : ''}</small></td>
                  <td className="tm-mono">{a.members}</td>
                  <td>{(a.sponsored?.lines || []).length ? (a.sponsored.lines.map(l => <small key={l.id} className="ag-joined">{lineText(l)}</small>)) : <small className="tp-sub">Nothing</small>}</td>
                  <td className="tm-mono">{money(a.paid_30d_cents)}</td>
                  <td className="tm-acts">
                    {['active', 'past_due', 'canceling'].includes(a.status) && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => setAsk({ team: a, action: 'pause' })}><PauseCircle size={14} aria-hidden="true" />Pause</button>}
                    {a.status === 'paused' && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => setAsk({ team: a, action: 'resume' })}><PlayCircle size={14} aria-hidden="true" />Resume</button>}
                    {a.status !== 'removed' && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => setAsk({ team: a, action: 'remove' })}><Ban size={14} aria-hidden="true" />Remove</button>}
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      )}

      <h3 className="tm-h3">Agency prices</h3>
      <p className="tp-sub">The owner and every agent on an agency pay these. Fresh leads spend is +10% for everyone. Monthly prices switch at each agent{'’'}s next bill; the plan at each owner{'’'}s next month.</p>
      <div className="tm-grid">
        {PRICE_FIELDS.map(([k, label]) => (
          <Field key={k} label={label}><input className="tp-input tm-mono" inputMode="decimal" value={draft[k]} onChange={e => setDraft({ ...draft, [k]: e.target.value })} /></Field>
        ))}
      </div>
      <div className="tm-row"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={savePrices}>Save agency prices</button></div>

      <Drawer open={!!ask} onClose={() => setAsk(null)} center title={ask ? `${words[ask.action][0]} ${ask.team.name}?` : ''} sub={ask?.team.owner}
        footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => { const a = ask; setAsk(null); run(() => api.adminSet(a.team.id, a.action), `${words[a.action][0]}d`) }}>{ask ? words[ask.action][0] : ''}</button>
          <button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(null)}>Cancel</button></>}>
        <p className="tp-sub">{ask ? words[ask.action][1] : ''} The owner and agents are told.</p>
      </Drawer>
    </>
  )
}
