import { useState } from 'react'
import { PhoneOutgoing, SlidersHorizontal } from 'lucide-react'
import { Chip, Drawer, Field, SampleTag, useNote } from '../../template/kit'
import { useAdmSource } from '../data'
import { useAdmDialer } from '../dialer1130'
import { usd, hours, usageOf, shortDay } from '../../lib/dialer.js'

// P1130 — admin Leads › Your own leads › Dialer. The add-on's price and rules (all editable here except the switch,
// which is CC-only on Brayden's yes) and who has it with their hours this period. Lines at once (P1137): 1 or 2,
// default 2; 3 shows but is locked ("Coming later"). Each agent's lines today (1 when their abandons went over the limit
// that day) and abandons today and over 30 days.
const LINES = [1, 2, 3]
const lineWord = n => `${n} ${n === 1 ? 'line' : 'lines'}`
const abandonLine = t => t && (t.connects + t.abandons) > 0 ? `${t.abandons} of ${t.connects + t.abandons} · ${t.pct}%` : '—'
export function DialerAdmin() {
  const src = useAdmSource()
  const v = useAdmDialer(src)
  const note = useNote()
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const s = v.settings
  if (v.missing || !s) return null
  const open = () => setEdit({ lines: String(s.lines_at_once ?? 2), tries: String(s.max_tries), ring: String(s.ring_secs), pub: String(s.public_cents / 100), team: String(s.team_cents / 100),
    agency: String((s.agency_cents ?? 12900) / 100), hours: String(s.included_minutes / 60), extra: String(s.overage_cents_per_hour / 100),
    texts: String(s.texts_included ?? 2000), block: String((s.text_block_cents ?? 1000) / 100) })
  const n = k => Number(edit?.[k])
  const ok = edit && n('tries') >= 1 && n('tries') <= 10 && n('ring') >= 10 && n('ring') <= 60 && n('pub') >= 1 && n('pub') <= 1000 && n('team') >= 1 && n('team') <= 1000
    && n('agency') >= 1 && n('agency') <= 1000 && n('hours') >= 1 && n('hours') <= 500 && n('extra') >= 0 && n('extra') <= 100
    && n('texts') >= 0 && n('texts') <= 100000 && n('block') >= 0 && n('block') <= 100
  const save = async () => {
    setBusy(true)
    try {
      await v.save({ lines_at_once: Number(edit.lines), max_tries: n('tries'), ring_secs: n('ring'), public_cents: Math.round(n('pub') * 100), team_cents: Math.round(n('team') * 100),
        agency_cents: Math.round(n('agency') * 100), included_minutes: Math.round(n('hours') * 60), overage_cents_per_hour: Math.round(n('extra') * 100),
        texts_included: Math.round(n('texts')), text_block_cents: Math.round(n('block') * 100) })
      note('Dialer settings saved' + (src === 'real' ? '' : ' (sample)')); setEdit(null)
    } catch (e) { note.bad(e.message) } finally { setBusy(false) }
  }
  return (
    <section className="rx-adm dl-adm" aria-label="Dialer">
      <div className="rx-adm-top">
        <span className="rx-adm-facts">
          <Chip tone={v.live ? 'green' : 'mute'}><PhoneOutgoing size={13} aria-hidden="true" />{v.live ? 'Dialer is on' : 'Dialer is off'}</Chip>
          <Chip tone="stone">{lineWord(s.lines_at_once)} at once</Chip>
          {src !== 'real' && <SampleTag>Sample</SampleTag>}
        </span>
        <span className="tp-grow" />
        <span className="rx-adm-price">Dialer + Text campaign, a week: <b className="tp-money">{usd(s.public_cents)}</b> · agency <b className="tp-money">{usd(s.agency_cents ?? 12900)}</b> · our team <b className="tp-money">{usd(s.team_cents)}</b> · {hours(s.included_minutes)} h + {(s.texts_included ?? 2000).toLocaleString('en-US')} texts · extra <b className="tp-money">{usd(s.overage_cents_per_hour)}</b>/h, <b className="tp-money">{usd(s.text_block_cents ?? 1000)}</b>/{(s.text_block ?? 1000).toLocaleString('en-US')} texts · {s.max_tries} tries</span>
        <button type="button" className="tp-btn ov-ghost" onClick={open}><SlidersHorizontal size={15} aria-hidden="true" />Dialer settings</button>
      </div>
      {(v.agents || []).length > 0 && (
        <div className="rx-adm-acc" role="region" aria-label="Agents with the Dialer">
          <table>
            <thead><tr><th>Agent</th><th>Status</th><th>Lines today</th><th>Abandons today</th><th>Abandons, 30 days</th><th>A week</th><th>Hours used</th><th>Texts sent</th><th>Renews</th></tr></thead>
            <tbody>{v.agents.map(a => {
              const u = usageOf({ minutes: a.minutes, included: a.included })
              return (
                <tr key={a.agent_id} className={u.level === 'over' || a.dropped ? 'is-bad' : ''}>
                  <td>{a.name}</td><td>{a.status === 'canceling' ? 'Cancelling' : a.status === 'past_due' ? 'Payment failed' : 'Active'}</td>
                  <td>{a.lines ? lineWord(a.lines) : '—'}{a.dropped && <small className="dl-adm-drop"> · dropped, abandons over {s.abandon_max_pct ?? 3}%</small>}</td>
                  <td className="tp-num">{abandonLine(a.today)}</td><td className="tp-num">{abandonLine(a.month)}</td>
                  <td className="tp-money">{usd(a.price_cents)}</td><td className="tp-num">{u.line}</td><td className="tp-num">{(a.texts || 0).toLocaleString('en-US')}</td><td>{shortDay(a.period_end)}</td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      )}
      <Drawer open={!!edit} onClose={() => setEdit(null)} title="Dialer settings" sub="Price changes apply from each agent’s next week. The on/off switch is set by our team."
        footer={<button type="button" className="tp-primary fx-accent" disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>}>
        {edit && <>
          <fieldset className="rx-camp" aria-label="Lines at once">
            <legend>Lines at once</legend>
            {LINES.map(k => (
              <label key={k} className={`rx-camp-opt${String(k) === edit.lines ? ' is-on' : ''}${k === 3 ? ' is-off' : ''}`}>
                <input type="radio" name="dl-lines" checked={String(k) === edit.lines} disabled={k === 3}
                  onChange={() => setEdit(x => ({ ...x, lines: String(k) }))} />
                <span><b>{lineWord(k)}</b><small>{k === 1 ? 'One call at a time, about 60–80 dials an hour.' : k === 2
                  ? 'Two ring together, about 120+ dials an hour. First to pick up is connected.' : 'Coming later'}</small></span>
              </label>
            ))}
            <small className="dl-adm-rule">Agents don’t see this. If an agent’s abandons go over {s.abandon_max_pct ?? 3}% in a day, their Dialer drops to 1 line until the next day and you get a note.</small>
          </fieldset>
          <div className="fx-form-grid">
            <Field label="Tries per lead" hint="On different days."><input inputMode="numeric" value={edit.tries} onChange={e => setEdit(x => ({ ...x, tries: e.target.value }))} /></Field>
            <Field label="Ring time, seconds"><input inputMode="numeric" value={edit.ring} onChange={e => setEdit(x => ({ ...x, ring: e.target.value }))} /></Field>
            <Field label="Price a week, $"><input inputMode="decimal" value={edit.pub} onChange={e => setEdit(x => ({ ...x, pub: e.target.value }))} /></Field>
            <Field label="Agency price a week, $"><input inputMode="decimal" value={edit.agency} onChange={e => setEdit(x => ({ ...x, agency: e.target.value }))} /></Field>
            <Field label="Our team price a week, $"><input inputMode="decimal" value={edit.team} onChange={e => setEdit(x => ({ ...x, team: e.target.value }))} /></Field>
            <Field label="Dialer hours a week"><input inputMode="decimal" value={edit.hours} onChange={e => setEdit(x => ({ ...x, hours: e.target.value }))} /></Field>
            <Field label="Extra time per hour, $"><input inputMode="decimal" value={edit.extra} onChange={e => setEdit(x => ({ ...x, extra: e.target.value }))} /></Field>
            <Field label="Texts a week"><input inputMode="numeric" value={edit.texts} onChange={e => setEdit(x => ({ ...x, texts: e.target.value }))} /></Field>
            <Field label="Per extra 1,000 texts, $"><input inputMode="decimal" value={edit.block} onChange={e => setEdit(x => ({ ...x, block: e.target.value }))} /></Field>
          </div>
        </>}
      </Drawer>
    </section>
  )
}
