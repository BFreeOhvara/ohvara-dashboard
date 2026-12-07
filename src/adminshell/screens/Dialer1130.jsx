import { useState } from 'react'
import { PhoneOutgoing, SlidersHorizontal } from 'lucide-react'
import { Chip, Drawer, Field, SampleTag, useNote } from '../../template/kit'
import { useAdmSource } from '../data'
import { useAdmDialer } from '../dialer1130'
import { usd, hours, usageOf, shortDay } from '../../lib/dialer.js'

// P1130 — admin Leads › Your own leads › Dialer. The add-on's price and rules (all editable here except the switch,
// which is CC-only on Brayden's yes) and who has it with their hours this period. Lines at once: 1 now; 2 and 3 show
// but are locked ("Coming later").
const LINES = [1, 2, 3]
export function DialerAdmin() {
  const src = useAdmSource()
  const v = useAdmDialer(src)
  const note = useNote()
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const s = v.settings
  if (v.missing || !s) return null
  const open = () => setEdit({ lines: '1', tries: String(s.max_tries), ring: String(s.ring_secs), pub: String(s.public_cents / 100), team: String(s.team_cents / 100),
    hours: String(s.included_minutes / 60), extra: String(s.overage_cents_per_hour / 100) })
  const n = k => Number(edit?.[k])
  const ok = edit && n('tries') >= 1 && n('tries') <= 10 && n('ring') >= 10 && n('ring') <= 60 && n('pub') >= 1 && n('pub') <= 1000 && n('team') >= 1 && n('team') <= 1000
    && n('hours') >= 1 && n('hours') <= 500 && n('extra') >= 0 && n('extra') <= 100
  const save = async () => {
    setBusy(true)
    try {
      await v.save({ lines_at_once: 1, max_tries: n('tries'), ring_secs: n('ring'), public_cents: Math.round(n('pub') * 100), team_cents: Math.round(n('team') * 100),
        included_minutes: Math.round(n('hours') * 60), overage_cents_per_hour: Math.round(n('extra') * 100) })
      note('Dialer settings saved' + (src === 'real' ? '' : ' (sample)')); setEdit(null)
    } catch (e) { note(e.message) } finally { setBusy(false) }
  }
  return (
    <section className="rx-adm dl-adm" aria-label="Dialer">
      <div className="rx-adm-top">
        <span className="rx-adm-facts">
          <Chip tone={v.live ? 'green' : 'mute'}><PhoneOutgoing size={13} aria-hidden="true" />{v.live ? 'Dialer is on' : 'Dialer is off'}</Chip>
          <Chip tone="stone">{s.lines_at_once} line at once</Chip>
          {src !== 'real' && <SampleTag>Sample</SampleTag>}
        </span>
        <span className="tp-grow" />
        <span className="rx-adm-price"><b className="tp-money">{usd(s.public_cents)}</b>/mo · team <b className="tp-money">{usd(s.team_cents)}</b> · {hours(s.included_minutes)} h included · extra <b className="tp-money">{usd(s.overage_cents_per_hour)}</b>/h · {s.max_tries} tries</span>
        <button type="button" className="tp-btn ov-ghost" onClick={open}><SlidersHorizontal size={15} aria-hidden="true" />Dialer settings</button>
      </div>
      {(v.agents || []).length > 0 && (
        <div className="rx-adm-acc" role="region" aria-label="Agents with the Dialer">
          <table>
            <thead><tr><th>Agent</th><th>Status</th><th>Price</th><th>Hours used</th><th>Renews</th></tr></thead>
            <tbody>{v.agents.map(a => {
              const u = usageOf({ minutes: a.minutes, included: a.included })
              return (
                <tr key={a.agent_id} className={u.level === 'over' ? 'is-bad' : ''}>
                  <td>{a.name}</td><td>{a.status === 'canceling' ? 'Cancelling' : a.status === 'past_due' ? 'Payment failed' : 'Active'}</td>
                  <td className="tp-money">{usd(a.price_cents)}</td><td className="tp-num">{u.line}</td><td>{shortDay(a.period_end)}</td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      )}
      <Drawer open={!!edit} onClose={() => setEdit(null)} title="Dialer settings" sub="Price changes apply from each agent’s next month. The on/off switch is set by our team."
        footer={<button type="button" className="tp-primary fx-accent" disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>}>
        {edit && <>
          <fieldset className="rx-camp" aria-label="Lines at once">
            <legend>Lines at once</legend>
            {LINES.map(k => (
              <label key={k} className={`rx-camp-opt${k === 1 ? ' is-on' : ' is-off'}`}>
                <input type="radio" name="dl-lines" checked={k === 1} disabled={k !== 1} readOnly />
                <span><b>{k} {k === 1 ? 'line' : 'lines'}</b><small>{k === 1 ? 'One call at a time.' : 'Coming later'}</small></span>
              </label>
            ))}
          </fieldset>
          <div className="fx-form-grid">
            <Field label="Tries per lead" hint="On different days."><input inputMode="numeric" value={edit.tries} onChange={e => setEdit(x => ({ ...x, tries: e.target.value }))} /></Field>
            <Field label="Ring time, seconds"><input inputMode="numeric" value={edit.ring} onChange={e => setEdit(x => ({ ...x, ring: e.target.value }))} /></Field>
            <Field label="Price a month, $"><input inputMode="decimal" value={edit.pub} onChange={e => setEdit(x => ({ ...x, pub: e.target.value }))} /></Field>
            <Field label="Team price a month, $"><input inputMode="decimal" value={edit.team} onChange={e => setEdit(x => ({ ...x, team: e.target.value }))} /></Field>
            <Field label="Hours included a month"><input inputMode="decimal" value={edit.hours} onChange={e => setEdit(x => ({ ...x, hours: e.target.value }))} /></Field>
            <Field label="Extra time per hour, $"><input inputMode="decimal" value={edit.extra} onChange={e => setEdit(x => ({ ...x, extra: e.target.value }))} /></Field>
          </div>
        </>}
      </Drawer>
    </section>
  )
}
