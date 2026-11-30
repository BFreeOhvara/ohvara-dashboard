import { useState } from 'react'
import { MessageSquareText, SlidersHorizontal } from 'lucide-react'
import { Chip, Drawer, Field, SampleTag, useNote } from '../../template/kit'
import { useAdmSource } from '../data'
import { useAdmTexting, KIND_WORD, ACTION_WORD } from '../sms1100'
import { pctText, usd0 } from '../../lib/reactivation.js'
import '../../template/react952.css'

// P1100 — admin Leads › Reactivation, the texting engine panel: today's sent / held / cap, replies, opt-outs and the
// 7-day stop rate, plus the last replies with how each was sorted (keyword or AI) and what we did. Settings: the
// daily cap, the hot-lead wait and the intro price. The switches are shown, never changed here (CC-only).
const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function TextingPanel() {
  const src = useAdmSource()
  const v = useAdmTexting(src)
  const note = useNote()
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  if (v.missing || !v.today) return null
  const t = v.today, r = v.reactivation || {}, sw = v.switches || {}
  const open = () => setEdit({ cap: String(v.settings.daily_cap), wait: String(r.hot_wait_mins), introOn: !!r.intro_on,
    intro: String((r.intro_cents ?? 0) / 100), introCount: String(r.intro_count) })
  const n = k => Number(edit?.[k])
  const ok = edit && n('cap') >= 1 && n('cap') <= 100000 && n('wait') >= 1 && n('wait') <= 240 && n('intro') >= 0 && n('intro') <= 500 && n('introCount') >= 1 && n('introCount') <= 1000
  const save = async () => {
    setBusy(true)
    try {
      await v.save({ daily_cap: n('cap'), hot_wait_mins: n('wait'), intro_on: edit.introOn, intro_cents: Math.round(n('intro') * 100), intro_count: n('introCount') })
      setEdit(null); note('Texting settings saved' + (src === 'real' ? '' : ' (sample)'))
    } catch (e) { note(e.message) } finally { setBusy(false) }
  }
  const N = [['Sent today', t.sent], ['Daily cap', t.cap], ['Held to tomorrow', t.held], ['Waiting', t.queued], ['Replies today', t.replies], ['Opt-outs today', t.opt_outs]]
  return (
    <section className="fx-card rx-tx" aria-label="Texting">
      <div className="rx-adm-top">
        <span className="rx-ic" aria-hidden="true"><MessageSquareText size={15} /></span><b>Texting</b>
        <span className="rx-adm-facts">
          <Chip tone={sw.sms_live ? 'green' : 'mute'}>{sw.sms_live ? 'Texting is on' : 'Texting is off'}</Chip>
          <Chip tone={sw.reactivation_live ? 'green' : 'mute'}>{sw.reactivation_live ? 'Old-lead campaigns on' : 'Old-lead campaigns off'}</Chip>
          {src !== 'real' && <SampleTag>Sample</SampleTag>}
        </span>
        <span className="tp-grow" />
        <span className="rx-adm-price">
          {r.intro_on ? <><b className="tp-money">{usd0(r.intro_cents)}</b> for the first {r.intro_count}, then </> : null}
          <b className="tp-money">{usd0(r.delivered_cents ?? 2000)}</b> per appointment or hot lead
        </span>
        <button type="button" className="tp-btn ov-ghost" onClick={open}><SlidersHorizontal size={15} aria-hidden="true" />Settings</button>
      </div>
      <dl className="rx-n rx-adm-n">
        {N.map(([k, x]) => <div key={k}><dt>{k}</dt><dd className="tp-money">{(x || 0).toLocaleString('en-US')}</dd></div>)}
        <div className={Number(v.week?.stop_rate) > 0.05 ? 'is-bad' : ''}><dt>Stop rate, 7 days</dt><dd className="tp-money">{pctText(Number(v.week?.stop_rate || 0))}</dd></div>
      </dl>
      <p className="rx-note">Order when the cap is reached: replies, then appointment texts, then follow-ups, then first texts. Anything over the cap waits for tomorrow (midnight Pacific), never dropped. Sent 8 AM to 8 PM in each person’s time zone, spread through the day.</p>
      {(v.replies || []).length > 0 && (
        <div className="rx-adm-acc" role="region" aria-label="Latest replies">
          <table>
            <thead><tr><th>When</th><th>Agent</th><th>Reply</th><th>Sorted as</th><th>How</th><th>What we did</th></tr></thead>
            <tbody>{v.replies.slice(0, 20).map((x, i) => (
              <tr key={i}><td>{when(x.at)}</td><td>{x.agent || '—'}</td><td className="rx-tx-body">{x.body}</td><td>{KIND_WORD[x.kind] || x.kind}</td>
                <td>{x.method === 'ai' ? 'AI' : x.method === 'keyword' ? 'Keyword' : 'Fallback'}</td><td>{ACTION_WORD[x.action] || x.action || '—'}</td></tr>))}</tbody>
          </table>
        </div>
      )}
      <Drawer open={!!edit} onClose={() => setEdit(null)} title="Texting settings" sub="The cap counts every text we send in a day, reset at midnight Pacific."
        footer={<button type="button" className="tp-primary fx-accent" disabled={!ok || busy} onClick={save}>Save settings</button>}>
        {edit && <>
          <Field label="Texts a day, at most" hint="Default 1,000."><input inputMode="numeric" value={edit.cap} onChange={e => setEdit({ ...edit, cap: e.target.value })} /></Field>
          <Field label="Hot lead: send the booking link if not called within (minutes)"><input inputMode="numeric" value={edit.wait} onChange={e => setEdit({ ...edit, wait: e.target.value })} /></Field>
          <label className="tp-check"><input type="checkbox" checked={edit.introOn} onChange={e => setEdit({ ...edit, introOn: e.target.checked })} /><span>Intro price for a new agent’s first deliveries</span></label>
          {edit.introOn && <>
            <Field label="Intro price ($)"><input inputMode="decimal" value={edit.intro} onChange={e => setEdit({ ...edit, intro: e.target.value })} /></Field>
            <Field label="For the first this many"><input inputMode="numeric" value={edit.introCount} onChange={e => setEdit({ ...edit, introCount: e.target.value })} /></Field>
          </>}
        </>}
      </Drawer>
    </section>
  )
}
