import { useState } from 'react'
import { RefreshCw, PlugZap, RotateCcw, ExternalLink, Save } from 'lucide-react'
import { ADS as api } from '../../hooks/metaAdsReal'
import {
  usd, perLead, when, adsManagerUrl, limitBar, campaignStatus, capHeadroom, CONNECTION_FIELDS, connectionPatch, templateRows,
  RULE_FIELDS, SWAP_MODES, rulesDraft, rulesPatch,
} from '../../lib/metaAds'
import { useAdsData } from './useAds1119'
import { Chip, Empty, Field, Seg, Switch, useNote } from '../../template/kit'
import '../../template/team1120.css'
import '../ads1119.css'

// P1119 — Admin › Ads: the fresh leads engine on Meta. The switch (meta_ads_live), the connection (IDs, Check
// connection, the template and how each agent's campaign compares to it), the account's spending limit, the scoring
// and swap rules, every agent's campaign, the Conversions API queue and the engine's log. Real data only.
// Backend: migration 300 (admin_meta_*), supabase/functions/meta-ads ('check' and 'tick' for admins).

export function AdsAdmin() {
  const { src, d, load } = useAdsData()
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const [connDraft, setConn] = useState(null)
  const [rulesDraftV, setRules] = useState(null)
  const [chk, setChk] = useState(null)
  const [refusal, setRefusal] = useState('')
  const run = async (fn, ok) => {
    setBusy(true)
    try { const r = await fn(); await load(); if (ok) note(typeof ok === 'function' ? ok(r) : ok); return r } catch (e) { note(e.message); return null } finally { setBusy(false) }
  }
  if (src !== 'real') return <Empty title="Real data only" sub="The fresh leads engine shows on the real admin side." />
  if (!d) return <p className="tp-sub">Loading…</p>
  if (d.error) return <Empty title="Not set up yet" sub="The fresh leads engine starts once migration 300 is applied." />
  const s = d.settings || {}
  // The forms start from what's saved; once edited, the draft wins.
  const conn = connDraft || Object.fromEntries(CONNECTION_FIELDS.map(([k]) => [k, s[k] || '']))
  const rules = rulesDraftV || rulesDraft(s)
  const names = Object.fromEntries((d.campaigns || []).map(c => [c.agent_id, c.name]))

  const flip = async on => {
    setRefusal('')
    setBusy(true)
    try { await api.setLive(on); await load(); note(on ? 'The engine is on' : 'The engine is off') } catch (e) { setRefusal(e.message); note(e.message) }
    setBusy(false)
  }
  const saveConn = () => {
    const { patch, error } = connectionPatch(conn)
    if (error) { note(error); return }
    run(() => api.saveSettings(patch), 'Connection saved')
  }
  const check = async () => {
    setBusy(true)
    try { const r = await api.check(); setChk(r); await load(); note(r?.error ? r.error : 'Connection checked') } catch (e) { setChk({ error: e.message }); note(e.message) }
    setBusy(false)
  }
  const saveRules = () => {
    const { patch, error } = rulesPatch(rules)
    if (error) { note(error); return }
    run(() => api.saveSettings(patch), 'Rules saved')
  }
  const sync = () => run(() => api.sync(), r => (r?.skipped === 'off' ? 'The engine is off, nothing to sync' : 'Synced'))

  // What we know about the connection: this session's check, else what the last check saved.
  const account = chk?.account || s.account || null
  const tpl = chk?.template ? { ...chk.template, page: chk.page, pixel: chk.pixel } : d.template
  const drift = chk?.drift || d.template?.drift || []
  const bar = limitBar(account)
  const tplRows = templateRows(tpl)

  return (
    <>
      <header className="fx-form-h"><h2>Fresh leads engine</h2><p>One campaign per agent, copied from the template. Agents pay first; each campaign can only spend what its agent has paid for.</p></header>

      <div className="tm-row">
        <span className="tp-grow"><b>Engine on</b><small className="tp-sub"> Off: nothing is made, changed or synced. Check connection still works.</small></span>
        <Switch on={!!d.live} label="Engine on" onChange={v => { if (!busy) flip(v) }} />
      </div>
      {refusal && <p className="kwa-refusal" role="alert">{refusal}</p>}

      <h3 className="tm-h3">Connection</h3>
      <div className="tm-grid">
        {CONNECTION_FIELDS.map(([k, label, hint]) => (
          <Field key={k} label={label} hint={hint}><input className="tp-input tm-mono" value={conn[k]} onChange={e => setConn({ ...conn, [k]: e.target.value })} /></Field>
        ))}
      </div>
      <div className="tm-row">
        <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={saveConn}><Save size={15} aria-hidden="true" />Save</button>
        <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={check}><PlugZap size={15} aria-hidden="true" />Check connection</button>
      </div>
      <dl className="kwa-facts">
        <dt>Token</dt><dd>{chk ? <Chip tone={chk.token ? 'green' : 'warn'}>{chk.token ? 'OK' : 'Failed'}</Chip> : s.token_ok == null ? 'Not checked yet' : <Chip tone={s.token_ok ? 'green' : 'warn'}>{s.token_ok ? 'OK' : 'Failed'}</Chip>}{s.token_checked_at && <small className="tp-sub"> checked {when(s.token_checked_at)}</small>}</dd>
        <dt>Ad account</dt><dd>{account ? `${account.name || '—'} · ${account.currency || '—'} · ${account.tz || '—'}` : '—'}</dd>
        <dt>Page</dt><dd>{tpl?.page || '—'}</dd>
        <dt>Pixel</dt><dd>{tpl?.pixel || '—'}</dd>
        <dt>Template</dt><dd>{tpl?.campaign ? <>Found · <span className="tm-mono">{tpl.adsets ?? 0}</span> ad set{tpl.adsets === 1 ? '' : 's'}, <span className="tm-mono">{tpl.ads ?? 0}</span> ad{tpl.ads === 1 ? '' : 's'}</> : 'Not found yet'}</dd>
        <dt>Region keys</dt><dd className="tm-mono">{chk?.regions ?? d.regions ?? 0}</dd>
      </dl>
      {chk?.missing?.length > 0 && <p className="kwa-refusal">Missing: {chk.missing.join(', ')}</p>}
      {chk?.error && <p className="kwa-refusal" role="alert">{chk.error}</p>}
      {chk?.errors?.length > 0 && <ul className="kwa-errs">{chk.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}

      <h3 className="tm-h3">Compare to template</h3>
      {!tpl?.campaign ? <p className="tp-sub">Run Check connection once the template ID is saved.</p>
        : drift.length === 0 ? <p className="tp-sub">Every agent campaign matches the template.</p> : (
          <div className="tm-scroll">
            <table className="tm-stats">
              <thead><tr><th scope="col">Agent</th><th scope="col">Level</th><th scope="col">Setting</th><th scope="col">Template</th><th scope="col">Campaign</th></tr></thead>
              <tbody>{drift.map((x, i) => (
                <tr key={i}><th scope="row">{names[x.agent_id] || 'Agent'}</th><td>{x.level === 'adset' ? 'Ad set' : 'Campaign'}</td><td className="tm-mono">{x.setting}</td>
                  <td className="tm-mono kwa-json">{JSON.stringify(x.template)}</td><td className="tm-mono kwa-json">{JSON.stringify(x.campaign)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}

      <details className="kwa-tpl">
        <summary>Template settings{s.template_checked_at ? ` (read ${when(s.template_checked_at)})` : ''}</summary>
        {tplRows.length === 0 ? <p className="tp-sub">Nothing read yet. Run Check connection.</p> : tplRows.map(([h, rows]) => (
          <div key={h} className="kwa-tpl-sec"><b>{h}</b>
            <dl className="kwa-facts">{rows.map(([l, v]) => <div key={l} className="kwa-fact"><dt>{l}</dt><dd className="tm-mono kwa-json">{v}</dd></div>)}</dl>
          </div>
        ))}
      </details>

      <h3 className="tm-h3">Account spending limit</h3>
      {bar.cap ? (
        <div className={`kwa-limit${bar.warn ? ' is-warn' : ''}`}>
          <div className="kwa-bar" role="progressbar" aria-label="Spent of the account spending limit" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bar.pct}><i style={{ width: `${bar.pct}%` }} /></div>
          <p><b className="tp-money">{usd(bar.spent)}</b> spent of <b className="tp-money">{usd(bar.cap)}</b> ({bar.pct}%){bar.warn && <> · <Chip tone="warn">Over 80%: raise the limit in Billing</Chip></>}</p>
        </div>
      ) : <p className="tp-sub">{account ? 'No spending limit set on the account. Set one to about a month of total spend.' : 'Run Check connection to read it.'}</p>}

      <h3 className="tm-h3">Rules</h3>
      <div className="tm-grid">
        {RULE_FIELDS.map(([k, label, kind, , , hint]) => (
          <Field key={k} label={`${label}${kind === 'dollars' ? ' ($)' : kind === 'pct' ? ' (%)' : ''}`} hint={hint}>
            <input className="tp-input tm-mono" inputMode="decimal" value={rules[k]} onChange={e => setRules({ ...rules, [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      <div className="tm-row">
        <Seg label="Swaps" value={rules.swap_mode} onChange={v => setRules({ ...rules, swap_mode: v })} options={SWAP_MODES} />
        <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={saveRules}><Save size={15} aria-hidden="true" />Save rules</button>
      </div>

      <div className="tm-row kwa-h-row">
        <h3 className="tm-h3 tp-grow">Agent campaigns</h3>
        <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={sync}><RefreshCw size={15} aria-hidden="true" />Sync now</button>
      </div>
      {(d.campaigns || []).length === 0 ? <Empty title="No campaigns yet" sub="An agent's campaign is made once they pay for fresh leads." /> : (
        <div className="tm-scroll">
          <table className="tm-stats kwa-camps">
            <thead><tr>
              <th scope="col">Agent</th><th scope="col">States</th><th scope="col">Status</th><th scope="col">Daily budget</th><th scope="col">Cap room</th>
              <th scope="col">Spent / collected</th><th scope="col">7 days</th><th scope="col">Creative</th><th scope="col">Last swap</th><th scope="col">Last error</th><th scope="col" />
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
                  <td className="tp-money">{usd(c.meta_budget_cents ?? c.budget_cents)}</td>
                  <td className="tp-money">{room == null ? '—' : usd(room)}</td>
                  <td><span className="tp-money">{usd(c.spend_cents)}</span> / <span className="tp-money">{usd(c.collected_cents)}</span></td>
                  <td><span className="tp-money">{usd(c.spend_7_cents)}</span> · <span className="tm-mono">{c.leads_7 ?? 0}</span> leads · <span className="tp-money">{cpl == null ? '—' : usd(cpl, true)}</span></td>
                  <td>{c.creative || '—'}</td>
                  <td>{when(c.last_swap)}</td>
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

      <h3 className="tm-h3">Conversions API</h3>
      <ul className="kwa-counts">
        <li><small>Waiting to send</small><b className="tp-num">{d.capi?.pending ?? 0}</b></li>
        <li><small>Sent, 7 days</small><b className="tp-num">{d.capi?.sent_7 ?? 0}</b></li>
        <li className={d.capi?.failed_7 ? 'is-warn' : ''}><small>Failed, 7 days</small><b className="tp-num">{d.capi?.failed_7 ?? 0}</b></li>
      </ul>

      <h3 className="tm-h3">Engine log</h3>
      {(d.log || []).length === 0 ? <p className="tp-sub">Nothing yet.</p> : (
        <ul className="kwa-log">{d.log.map(l => (
          <li key={l.id} className={l.ok ? '' : 'is-bad'}>
            <span className="tm-mono">{when(l.at)}</span><b>{l.kind}</b>{l.agent_id && <span>{names[l.agent_id] || ''}</span>}<span className="tp-grow">{l.detail}</span>
          </li>
        ))}</ul>
      )}
    </>
  )
}
