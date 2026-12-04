import { useEffect, useMemo, useRef, useState } from 'react'
import { Upload, Copy, Check, X, Pencil } from 'lucide-react'
import { ADS as api } from '../../hooks/metaAdsReal'
import {
  usd, idx, ctrPct, when, imageProblem, creativeProblem, creativeBody, CREATIVE_RULES, TEXT_LIMITS as L, CREATIVE_STATUS, VERDICT_WORD,
  EMPTY_CREATIVE, winnersOf, anglesOf, promptsText, pendingSwaps, SWAP_WORD, SWAP_TONE, REASON_WORD,
} from '../../lib/metaAds'
import { useAdsData } from './useAds1119'
import { Chip, Empty, Field, useNote } from '../../template/kit'
import '../../template/team1120.css'
import '../ads1119.css'

// P1119 — Admin › Creatives: the library every agent's campaign runs from (one live creative per agent, different
// agents on different ones), each creative's score across agents, the swaps waiting for an OK, and the next batch of
// ChatGPT prompts built on what's winning. Real data only. Backend: migration 301 (ad_creatives, admin_creative_*,
// admin_swap_decide), images in the private 'ad-creatives' bucket.

const Count = ({ n, max, rec }) => <span className={`kwa-count${n > max ? ' is-over' : rec && n > rec ? ' is-warn' : ''}`}>{n}/{rec || max}{rec ? ` (max ${max})` : ''}</span>

function TextFields({ draft, set }) {
  const len = k => String(draft[k] || '').length
  const on = k => e => set({ ...draft, [k]: e.target.value })
  return (
    <>
      <Field label="Name" hint={<Count n={len('name')} max={L.name} />}><input className="tp-input" maxLength={L.name} value={draft.name} onChange={on('name')} /></Field>
      <Field label="Headline" hint={<Count n={len('headline')} max={L.headline} rec={L.headlineRec} />}><input className="tp-input" maxLength={L.headline} value={draft.headline} onChange={on('headline')} /></Field>
      <Field label="Primary text" hint={<Count n={len('primary_text')} max={L.primary_text} />}><textarea className="tp-input fx-ta" rows={4} maxLength={L.primary_text} value={draft.primary_text} onChange={on('primary_text')} /></Field>
      <Field label="Description (optional)" hint={<Count n={len('description')} max={L.description} />}><input className="tp-input" maxLength={L.description} value={draft.description || ''} onChange={on('description')} /></Field>
      <Field label="Angle" hint="A short tag, e.g. family home, payoff, peace of mind"><input className="tp-input" maxLength={L.angle} value={draft.angle} onChange={on('angle')} /></Field>
    </>
  )
}

function UploadForm({ busy, onSave }) {
  const [file, setFile] = useState(null)
  const [draft, setDraft] = useState(EMPTY_CREATIVE)
  const [preview, setPreview] = useState(null)
  const [key, setKey] = useState(0)
  const shown = useRef(null)
  useEffect(() => () => { if (shown.current) URL.revokeObjectURL(shown.current) }, [])
  const pick = f => {
    if (shown.current) URL.revokeObjectURL(shown.current)
    shown.current = f ? URL.createObjectURL(f) : null
    setFile(f)
    setPreview(shown.current)
  }
  const save = async () => {
    const ok = await onSave(file, draft)
    if (ok) { pick(null); setDraft(EMPTY_CREATIVE); setKey(k => k + 1) }
  }
  return (
    <div className="kwa-upload">
      <p className="kwa-rules">{CREATIVE_RULES}</p>
      <div className="kwa-upload-in">
        <label className="kwa-drop">
          {preview ? <img src={preview} alt="The picked image" /> : <span><Upload size={18} aria-hidden="true" />JPG or PNG, up to 10 MB, square 1080 × 1080</span>}
          <input key={key} type="file" accept="image/jpeg,image/png" className="kwa-file" aria-label="Creative image" onChange={e => pick(e.target.files?.[0] || null)} />
        </label>
        <div className="kwa-upload-f"><TextFields draft={draft} set={setDraft} /></div>
      </div>
      <div className="tm-row"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={save}><Upload size={15} aria-hidden="true" />Add creative</button></div>
    </div>
  )
}

function CreativeCard({ c, url, busy, onStatus, onEdit }) {
  const [edit, setEdit] = useState(null)
  const [label, tone] = CREATIVE_STATUS[c.status] || CREATIVE_STATUS.testing
  const sc = c.score || {}
  return (
    <li className="kwa-cr">
      <div className="kwa-cr-img">{url ? <img src={url} alt={c.name} loading="lazy" /> : <span className="tp-sub">No preview</span>}</div>
      <div className="kwa-cr-b">
        <div className="tm-row"><b className="tp-grow">{c.name}</b><Chip tone={tone}>{label}</Chip></div>
        <small className="tp-sub">{c.angle} · added {when(c.created_at)}</small>
        {edit ? (
          <div className="kwa-cr-edit">
            <TextFields draft={edit} set={setEdit} />
            <p className="tp-sub">Changes apply to the next ad made from it. A running ad is never edited.</p>
            <div className="tm-row">
              <button type="button" className="tp-primary sm fx-accent" disabled={busy} onClick={async () => { if (await onEdit(c.id, edit)) setEdit(null) }}>Save text</button>
              <button type="button" className="fx-pillbtn" onClick={() => setEdit(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <p className="kwa-cr-hl">{c.headline}</p>
            <p className="kwa-cr-txt">{c.primary_text}</p>
            {c.description && <p className="tp-sub">{c.description}</p>}
          </>
        )}
        <dl className="kwa-score">
          <div><dt>Spend</dt><dd className="tp-money">{usd(sc.spend_cents)}</dd></div>
          <div><dt>Leads</dt><dd className="tm-mono">{sc.leads ?? 0}</dd></div>
          <div><dt>Cost per lead</dt><dd className="tp-money">{sc.cpl_cents == null ? '—' : usd(sc.cpl_cents, true)}</dd></div>
          <div><dt>Lead index</dt><dd className="tm-mono">{idx(sc.lead_index)}</dd></div>
          <div><dt>Booked index</dt><dd className="tm-mono">{idx(sc.booked_index)}</dd></div>
          <div><dt>CTR</dt><dd className="tm-mono">{ctrPct(sc.ctr)}</dd></div>
          <div><dt>Agents judged / now</dt><dd className="tm-mono">{sc.agents_judged ?? 0} / {sc.agents_now ?? 0}</dd></div>
          <div><dt>Verdict</dt><dd>{sc.verdict ? VERDICT_WORD[sc.verdict] : 'Not run yet'}</dd></div>
        </dl>
        <div className="tm-row kwa-cr-acts">
          {Object.entries(CREATIVE_STATUS).filter(([k]) => k !== c.status).map(([k, [w]]) => (
            <button key={k} type="button" className="fx-pillbtn" disabled={busy} onClick={() => onStatus(c, k)}>{k === 'retired' ? 'Retire' : `Mark ${w.toLowerCase()}`}</button>
          ))}
          {!edit && <button type="button" className="fx-pillbtn" onClick={() => setEdit({ name: c.name, headline: c.headline, primary_text: c.primary_text, description: c.description || '', angle: c.angle })}><Pencil size={13} aria-hidden="true" />Edit text</button>}
        </div>
      </div>
    </li>
  )
}

export function CreativesAdmin() {
  const { src, d, load } = useAdsData()
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const [urls, setUrls] = useState({})
  const creatives = useMemo(() => (d && !d.error ? d.creatives || [] : []), [d])
  const pathsKey = creatives.map(c => c.image_path).join('|')
  useEffect(() => {
    const paths = pathsKey ? pathsKey.split('|').filter(p => !urls[p]) : []
    if (!paths.length) return undefined
    let alive = true
    api.imageUrls(paths).then(m => { if (alive) setUrls(u => ({ ...u, ...m })) }, () => {})
    return () => { alive = false }
  }, [pathsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn, ok) => {
    setBusy(true)
    try { await fn(); await load(); note(ok); return true } catch (e) { note(e.message); return false } finally { setBusy(false) }
  }
  if (src !== 'real') return <Empty title="Real data only" sub="Creatives show on the real admin side." />
  if (!d) return <p className="tp-sub">Loading…</p>
  if (d.error) return <Empty title="Not set up yet" sub="Creatives start once migration 301 is applied." />

  const add = (file, draft) => {
    const bad = imageProblem(file) || creativeProblem(draft)
    if (bad) { note(bad); return Promise.resolve(false) }
    return run(async () => { const path = await api.upload(file); await api.saveCreative({ ...creativeBody(draft), image_path: path }) }, 'Creative added')
  }
  const editText = (id, draft) => {
    const bad = creativeProblem(draft)
    if (bad) { note(bad); return Promise.resolve(false) }
    return run(() => api.saveCreative({ id, ...creativeBody(draft) }), 'Saved. It applies to the next ad made from it')
  }
  const setStatus = (c, k) => run(() => api.setStatus(c.id, k), `${c.name}: ${CREATIVE_STATUS[k][0]}`)
  const waiting = pendingSwaps(d.swaps)
  const recent = (d.swaps || []).filter(w => w.status !== 'proposed').slice(0, 12)
  const winners = winnersOf(creatives)
  const angles = anglesOf(winners)
  const copyPrompts = async () => {
    try { await navigator.clipboard.writeText(promptsText(winners)); note('10 prompts copied') } catch { note('Couldn’t copy. Try again.') }
  }

  return (
    <>
      <header className="fx-form-h"><h2>Creatives</h2><p>Every agent runs one creative at a time, and different agents run different ones. A creative is judged by spend, not days.</p></header>

      <h3 className="tm-h3">Swaps waiting{waiting.length ? ` (${waiting.length})` : ''}</h3>
      {waiting.length === 0 ? <p className="tp-sub">Nothing waiting for an OK.</p> : (
        <ul className="tp-list tm-list">{waiting.map(w => (
          <li key={w.id} className="fx-mrow">
            <span className="tp-grow"><b>{w.agent}: {w.from || 'none'} → {w.to}</b><small>{REASON_WORD[w.reason] || w.reason} · {w.why} · {when(w.proposed_at)}</small></span>
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.decideSwap(w.id, true), `Swap approved for ${w.agent}`)}><Check size={13} aria-hidden="true" />Approve</button>
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.decideSwap(w.id, false), 'Swap skipped')}><X size={13} aria-hidden="true" />Skip</button>
          </li>
        ))}</ul>
      )}
      {recent.length > 0 && (
        <details className="kwa-tpl">
          <summary>Recent swaps</summary>
          <ul className="tp-list tm-list">{recent.map(w => (
            <li key={w.id} className="fx-mrow">
              <span className="tp-grow"><b>{w.agent}: {w.from || 'none'} → {w.to}</b><small>{REASON_WORD[w.reason] || w.reason} · {when(w.done_at || w.proposed_at)}{w.error ? ` · ${w.error}` : ''}</small></span>
              <Chip tone={SWAP_TONE[w.status] || 'mute'}>{SWAP_WORD[w.status] || w.status}</Chip>
            </li>
          ))}</ul>
        </details>
      )}

      <h3 className="tm-h3">Winners and their angles</h3>
      {winners.length === 0 ? <p className="tp-sub">No winners yet. A winner needs a high lead index in 2 or more agents and enough leads.</p> : (
        <ul className="kwa-angles">{angles.map(a => <li key={a.angle}><b>{a.angle}</b><small className="tp-sub"> <span className="tm-mono">{a.n}</span> winner{a.n === 1 ? '' : 's'} · <span className="tm-mono">{a.leads}</span> leads</small></li>)}</ul>
      )}
      <div className="tm-row"><button type="button" className="tp-btn ov-ghost" onClick={copyPrompts}><Copy size={15} aria-hidden="true" />Copy ChatGPT prompts for the next 10</button></div>

      <h3 className="tm-h3">Add a creative</h3>
      <UploadForm busy={busy} onSave={add} />

      <h3 className="tm-h3">Library{creatives.length ? ` (${creatives.length})` : ''}</h3>
      {creatives.length === 0 ? <Empty title="No creatives yet" sub="Add the first batch above." /> : (
        <ul className="kwa-grid">{creatives.map(c => <CreativeCard key={c.id} c={c} url={urls[c.image_path]} busy={busy} onStatus={setStatus} onEdit={editText} />)}</ul>
      )}
    </>
  )
}
