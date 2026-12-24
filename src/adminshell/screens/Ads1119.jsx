import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { isHiccup } from '../../lib/keep.js'
import { PageError } from '../../components/shared/PageError'
import { LogoWait } from '../../components/shared/Loader'
import { RefreshCw, RotateCcw, ExternalLink, Check, X, Save, PlugZap } from 'lucide-react'
import { ADS as api } from '../../hooks/metaAdsReal'
import { usd, perLead, when, adsManagerUrl, campaignStatus, capHeadroom, SWAP_MODES, rulesDraft, rulesPatch, pendingSwaps, REASON_WORD, CONNECTION_FIELDS, connectionPatch, missingLine, liveRefusal, checkSummary } from '../../lib/metaAds'
import { useAdsData } from './useAds1119'
import { CreativesAdmin } from './Creatives1119'
import { Chip, Empty, Field, PillTabs, Seg, Switch, useNote } from '../../template/kit'
import '../../template/team1120.css'
import '../ads1119.css'
import { REAL_FRESH } from '../../hooks/freshReal'
import { SAMPLE_FRESH } from '../../template/freshSample'
import { REAL_SERVICING } from '../../hooks/servicingReal'
import { SAMPLE_SERVICING } from '../../template/servicingSample'

// P1119 — Admin › Ads, on Meta. P1129 (Brayden, Dec 3: "I can see ads in Meta itself"): only what Meta can't show him.
// Campaigns: the engine switch, swap approvals (and whether each swap needs an OK), every agent's campaign (status,
// spent vs collected, its last error with Retry) and recent engine errors. Creatives: the library, one tab over
// (Creatives was its own rail page). Gone from the screen, still in meta_ads_settings: the connection IDs, the template
// compare, the account spending limit, the scoring rules, the Conversions API counts and the full engine log (Meta
// shows these, or they never change; Claude changes them). Backend: migration 301 (admin_meta_*), functions/meta-ads.
// P1134: the Connection card is back (the 4 IDs, Save, Check connection → meta-ads `check` in plain words; the token
// stays a function secret). The bar under the switch lists only the IDs actually missing.

const TABS = [['campaigns', 'Campaigns'], ['creatives', 'Creatives']]

export function AdsAdmin({ data }) {
  const { src, d, load } = data
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState('')
  const [connDraft, setConn] = useState(null)
  const [chk, setChk] = useState(null)
  const run = async (fn, ok) => {
    setBusy(true)
    try { const r = await fn(); await load(); if (ok) note(typeof ok === 'function' ? ok(r) : ok); return r } catch (e) { note.bad(e.message); return null } finally { setBusy(false) }
  }
  if (src !== 'real') return <Empty title="Real data only" sub="Each agent's campaign shows on the real admin side." />
  if (!d) return <LogoWait h={260} onRetry={load} />
  if (isHiccup(d.error)) return <PageError part onRetry={load} />
  if (d.error) return <Empty title="Not set up yet" sub="Ads start once migration 301 is applied." />
  const s = d.settings || {}
  const names = Object.fromEntries((d.campaigns || []).map(c => [c.agent_id, c.name]))

  const flip = async on => {
    setRefusal('')
    setBusy(true)
    try { await api.setLive(on); await load(); note(on ? 'Ads are on' : 'Ads are off') } catch (e) { const m = liveRefusal(e.message, s); setRefusal(m); note.bad(m) }
    setBusy(false)
  }
  // Only the swap mode changes here; the other rules go back as they're saved.
  const setSwapMode = mode => {
    const { patch, error } = rulesPatch({ ...rulesDraft(s), swap_mode: mode })
    if (error) { note.bad(error); return }
    run(() => api.saveSettings(patch), mode === 'auto' ? 'Swaps happen on their own now' : 'Each swap waits for your OK now')
  }
  // The boxes start from what's saved; once edited, the draft wins.
  const conn = connDraft || Object.fromEntries(CONNECTION_FIELDS.map(([k]) => [k, s[k] || '']))
  const saveConn = async () => {
    const { patch, error } = connectionPatch(conn)
    if (error) { note.bad(error); return }
    if (await run(async () => { await api.saveSettings(patch); return true }, 'Connection saved')) { setConn(null); setRefusal('') }
  }
  const check = async () => {
    setBusy(true)
    try { const r = await api.check(); setChk(r); await load(); if (r?.error) note.bad('Check connection failed'); else note('Connection checked') } catch (e) { setChk({ error: e.message }); note.bad(e.message) }
    setBusy(false)
  }
  const sum = checkSummary(chk)
  const missing = missingLine(s)
  const sync = () => run(() => api.sync(), r => (r?.skipped === 'off' ? 'Ads are off, nothing to sync' : 'Synced'))
  const waiting = pendingSwaps(d.swaps)
  const errors = (d.log || []).filter(l => !l.ok).slice(0, 5)
  const swapMode = rulesDraft(s).swap_mode

  return (
    <>
      <header className="fx-form-h"><h2>Each agent's campaign</h2><p>One campaign per agent. Each one only spends what its agent has paid for. Results and creative performance are in Meta.</p></header>

      <div className="tm-row">
        <span className="tp-grow"><b>Ads on</b><small className="tp-sub"> Off: no campaign is made, changed or synced.</small></span>
        <Switch on={!!d.live} label="Ads on" onChange={v => { if (!busy) flip(v) }} />
      </div>
      {refusal && <p className="kwa-refusal" role="alert">{refusal}</p>}
      {missing && !refusal && <p className="kwa-refusal">{missing}</p>}

      <h3 className="tm-h3">Connection</h3>
      <div className="tm-grid">
        {CONNECTION_FIELDS.map(([k, label, hint]) => (
          <Field key={k} label={label} hint={hint}><input className="tp-input tm-mono" value={conn[k]} spellCheck={false} autoComplete="off" onChange={e => setConn({ ...conn, [k]: e.target.value })} /></Field>
        ))}
      </div>
      <div className="tm-row">
        <button type="button" className="tp-primary fx-accent" disabled={busy || !connDraft} onClick={saveConn}><Save size={15} aria-hidden="true" />Save</button>
        <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={check}><PlugZap size={15} aria-hidden="true" />Check connection</button>
        <small className="tp-sub tp-grow">{s.token_checked_at ? `Last checked ${when(s.token_checked_at)}${s.token_ok === false ? ' · token failed' : ''}${s.account?.name ? ` · ${s.account.name}` : ''}` : 'Not checked yet'}</small>
      </div>
      {sum && <div className={`kwa-check ${sum.ok ? 'is-ok' : 'is-bad'}`} role="status">
        <b>{sum.line}</b>
        {sum.notes.length > 0 && <ul className="kwa-errs">{sum.notes.map((t, i) => <li key={i}>{t}</li>)}</ul>}
      </div>}

      <div className="tm-row kwa-h-row">
        <h3 className="tm-h3 tp-grow">Creative swaps{waiting.length ? ` (${waiting.length} waiting)` : ''}</h3>
        <Seg label="Swaps" value={swapMode} onChange={v => { if (!busy && v !== swapMode) setSwapMode(v) }} options={SWAP_MODES} />
      </div>
      {waiting.length === 0 ? <p className="tp-sub">{swapMode === 'auto' ? 'Swaps happen on their own.' : 'Nothing waiting for your OK.'}</p> : (
        <ul className="tp-list tm-list">{waiting.map(w => (
          <li key={w.id} className="fx-mrow">
            <span className="tp-grow"><b>{w.agent}: {w.from || 'none'} → {w.to}</b><small>{REASON_WORD[w.reason] || w.reason} · {w.why} · {when(w.proposed_at)}</small></span>
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.decideSwap(w.id, true), `Swap approved for ${w.agent}`)}><Check size={13} aria-hidden="true" />Approve</button>
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.decideSwap(w.id, false), 'Swap skipped')}><X size={13} aria-hidden="true" />Skip</button>
          </li>
        ))}</ul>
      )}

      <div className="tm-row kwa-h-row">
        <h3 className="tm-h3 tp-grow">Agent campaigns</h3>
        <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={sync}><RefreshCw size={15} aria-hidden="true" />Sync now</button>
      </div>
      {(d.campaigns || []).length === 0 ? <Empty title="No campaigns yet" sub="An agent's campaign is made once they pay for fresh leads." /> : (
        <div className="tm-scroll">
          <table className="tm-stats kwa-camps">
            <thead><tr>
              <th scope="col">Agent</th><th scope="col">States</th><th scope="col">Status</th><th scope="col">Cap room</th>
              <th scope="col">Spent / collected</th><th scope="col">7 days</th><th scope="col">Creative</th><th scope="col">Last error</th><th scope="col" />
            </tr></thead>
            <tbody>{d.campaigns.map(c => {
              const [word, tone] = campaignStatus(c)
              const room = capHeadroom(c)
              const cpl = perLead(c.spend_7_cents, c.leads_7)
              const link = adsManagerUrl(s.ad_account_id, c.campaign_id)
              return (
                <tr key={c.agent_id}>
                  <th scope="row">{c.name || 'Agent'}<small className="tp-sub tm-mono"> {c.code || ''}</small></th>
                  <td className="tm-mono">{(c.states || []).join(' ') || '—'}</td>
                  <td><Chip tone={tone}>{word}</Chip>{c.pending && <small className="tp-sub"> change waiting</small>}</td>
                  <td className="tp-money">{room == null ? '—' : usd(room)}</td>
                  <td><span className="tp-money">{usd(c.spend_cents)}</span> / <span className="tp-money">{usd(c.collected_cents)}</span></td>
                  <td><span className="tp-money">{usd(c.spend_7_cents)}</span> · <span className="tm-mono">{c.leads_7 ?? 0}</span> leads · <span className="tp-money">{cpl == null ? '—' : usd(cpl, true)}</span></td>
                  <td>{c.creative || '—'}</td>
                  <td className="kwa-err">{c.last_error ? <><span>{c.last_error}</span><small className="tp-sub"> {when(c.error_at)}</small></> : '—'}</td>
                  <td className="tm-acts">
                    {c.last_error && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.retry(c.agent_id), `Retrying ${c.name}`)}><RotateCcw size={13} aria-hidden="true" />Retry</button>}
                    {link && <a className="fx-pillbtn" href={link} target="_blank" rel="noreferrer"><ExternalLink size={13} aria-hidden="true" />Ads Manager</a>}
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      )}

      {errors.length > 0 && <>
        <h3 className="tm-h3">Recent errors</h3>
        <ul className="kwa-log">{errors.map(l => (
          <li key={l.id} className="is-bad">
            <span className="tm-mono">{when(l.at)}</span><b>{l.kind}</b>{l.agent_id && <span>{names[l.agent_id] || ''}</span>}<span className="tp-grow">{l.detail}</span>
          </li>
        ))}</ul>
      </>}
    </>
  )
}

// P1161 (Brayden, Dec 12): Fresh leads stay Coming soon for agents (no way to buy them) until this is on, after the
// $5 Meta test. Agents who already have Fresh leads are untouched either way. Server: migration 325.
function FreshSwitch({ src }) {
  const side = src === 'real' ? REAL_FRESH : SAMPLE_FRESH
  const read = side.useOpen()
  const [mine, setMine] = useState(null)
  const [busy, setBusy] = useState(false)
  const note = useNote()
  const on = mine ?? read
  const flip = async v => {
    if (busy) return
    setBusy(true)
    try { const now = await side.set(v); setMine(now); note(now ? 'Fresh leads are open to agents' : 'Fresh leads show Coming soon') } catch (e) { note.bad(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="tm-row" data-fresh-switch={on ? 'open' : 'soon'}>
      <span className="tp-grow"><b>Fresh leads open to agents</b><small className="tp-sub"> Off: agents see Coming soon and can't buy Fresh leads. Turn on after the Meta test.</small></span>
      <Switch on={!!on} label="Fresh leads open to agents" onChange={flip} />
    </div>
  )
}

// P1011 (Brayden, Dec 14): Servicing stays Coming soon for agents (no way to start it, Team Leaders can't pay for it)
// until this is on, once there are VAs to do the work. Agents who already have Servicing keep it. Server: migration 333.
function ServicingSwitch({ src }) {
  const side = src === 'real' ? REAL_SERVICING : SAMPLE_SERVICING
  const read = side.useOpen()
  const [mine, setMine] = useState(null)
  const [busy, setBusy] = useState(false)
  const note = useNote()
  const on = mine ?? read
  const flip = async v => {
    if (busy) return
    setBusy(true)
    try { const now = await side.set(v); setMine(now); note(now ? 'Servicing is open to agents' : 'Servicing shows Coming soon') } catch (e) { note.bad(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="tm-row" data-servicing-switch={on ? 'open' : 'soon'}>
      <span className="tp-grow"><b>Servicing open to agents</b><small className="tp-sub"> Off: agents see Coming soon and can't start Servicing, and Team Leaders can't pay for it. Turn on once VAs are ready.</small></span>
      <Switch on={!!on} label="Servicing open to agents" onChange={flip} />
    </div>
  )
}

// Admin › Ads: Campaigns · Creatives. ?tab=creatives opens the library; ?add=1 opens its upload (the rail's + menu).
export function AdsPage() {
  const data = useAdsData()
  const [sp, setSp] = useSearchParams()
  const tab = TABS.some(t => t[0] === sp.get('tab')) ? sp.get('tab') : 'campaigns'
  const setTab = t => setSp(t === 'campaigns' ? {} : { tab: t }, { replace: true })
  const adding = sp.get('add') === '1'
  const closeAdd = () => setSp(p => { const n = new URLSearchParams(p); n.delete('add'); return n }, { replace: true })
  return (
    <div className="tp-page adm-work adm-meta">
      <PillTabs label="Ads" className="fx-ptabs adm-pagetabs" itemClass="fx-ptab" value={tab} onChange={setTab} items={TABS.map(([key, label]) => ({ key, label }))} />
      <section className="fx-tile fx-panel" aria-label={tab === 'creatives' ? 'Creatives' : 'Campaigns'}><div className="fx-form" key={tab} role="tabpanel">
        {tab === 'creatives' ? <CreativesAdmin data={data} adding={adding} onAdding={on => (on ? setSp({ tab: 'creatives', add: '1' }, { replace: true }) : closeAdd())} /> : <><FreshSwitch src={data.src} /><ServicingSwitch src={data.src} /><AdsAdmin data={data} /></>}
      </div></section>
    </div>
  )
}
