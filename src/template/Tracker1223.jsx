import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { Avatar, Drawer, Empty, Field, Switch } from './kit'
import { Select } from './Select'
import { stepIndex, dailyLine, CARRIERS } from '../lib/tracker1223.js'
import { ownRules } from '../lib/own1245.js'
import { OwnRules } from './Own1245'
import { pathRules } from '../lib/path1234.js'
import AthenaAdmin from './AthenaAdmin1224'
import { dayList } from './days1244.js'
import './tracker1223.css'

// P1223, cut down by P1244: who came to training, and the rules behind On Track, Watch and Off Track. Both open from the
// team's gear (Admin: the gear on the Steps tab). The list itself is Agents1244.jsx, a person's page is Person1244.jsx.

// ── Who came to training ───────────────────────────────────────────────────────────────────────────────────────────
export function Training({ open, rows, busy, onClose, onTick }) {
  const days = useMemo(() => dayList(false).filter(x => ![0, 6].includes(new Date(`${x.value}T12:00:00`).getDay())).slice(0, 10), [])
  const [day, setDay] = useState(days[0].value)
  const who = rows.filter(r => stepIndex(r.step) >= stepIndex('academy')).sort((a, b) => a.name.localeCompare(b.name))
  const n = who.filter(r => (r.training || []).includes(day)).length
  return (
    <Drawer open={open} onClose={onClose} title="Who came to training?" sub={`${n} of ${who.length} came`}>
      <div className="t23-p" data-tracker-training>
        <Select label="Day" value={day} options={days} onChange={setDay} search={false} />
        {who.length === 0 ? <Empty title="Nobody to tick yet" sub="People show here once they reach Academy." /> : <ul className="t23-train">{who.map(r => {
          const came = (r.training || []).includes(day)
          return <li key={r.id}><button type="button" role="checkbox" aria-checked={came} disabled={busy} onClick={() => onTick(r, !came, day)}><Avatar name={r.name} id={r.agent_id || r.id} /><span className="tp-grow">{r.name}</span><i aria-hidden="true">{came && <Check size={14} />}</i></button></li>
        })}</ul>}
      </div>
    </Drawer>
  )
}

// ── Settings: every rule in plain words ────────────────────────────────────────────────────────────────────────────
const NUM = [
  ['No exam booked', 'days into the course', 'exam_watch', 'exam_off'], ['A carrier is waiting', 'days without moving', 'carrier_watch', 'carrier_off'],
  ['Selling, no deal', 'days since the last one', 'deal_watch', 'deal_off'],
]
const PICK_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')
// P1234: the course and the recruit's page, when it's on for this team
const PATH_NUM = [['On one chapter', 'days on the same chapter', 'chapter_watch', 'chapter_off'], ['No check-in', 'hours: email them, then tell the leader', 'quiet_nudge', 'quiet_leader']]
const PATH_ONE = [['Behind the group', 'chapters behind', 'behind_by'], ['Low quiz score', 'under this is Watch, %', 'quiz_low'], ['Much slower than usual', 'times the usual hours on a chapter', 'slow_times']]
export function Rules({ open, rules, rows, admin, real, paths, own, busy, onClose, onSave }) {
  const [v, setV] = useState(rules)
  const [o, setO] = useState(() => ownRules(rules)) // P1245
  const [w, setW] = useState(() => ({ course_link: '', ...pathRules(rules) }))
  const pn = (k, label) => <input className="tp-input tm-mono" inputMode="numeric" aria-label={label} value={w[k]} onChange={e => setW(x => ({ ...x, [k]: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '').slice(0, 3)) }))} />
  const set = p => setV(x => ({ ...x, ...p }))
  const flip = (k, x) => set({ [k]: v[k].includes(x) ? v[k].filter(y => y !== x) : [...v[k], x] })
  const n = (k, label) => <input className="tp-input tm-mono" inputMode="numeric" aria-label={label} value={v[k]} onChange={e => set({ [k]: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '').slice(0, 3)) })} />
  const nums = ['exam_watch', 'exam_off', 'carrier_watch', 'carrier_off', 'deal_watch', 'deal_off', 'same_step', 'close_goal', 'close_min_calls', 'states_now', 'states_later']
  const pathBad = !paths ? '' : [...PATH_NUM.flatMap(x => x.slice(2)), ...PATH_ONE.map(x => x[2])].some(k => !w[k]) ? 'Fill in every number.' : w.chapter_off <= w.chapter_watch ? 'Off Track has to be more days than Watch.' : w.quiet_leader <= w.quiet_nudge ? 'Telling the leader comes after the email.' : w.course_link && !/^https:\/\/[^\s"<>]+$/.test(w.course_link) ? 'The course link starts with https://' : ''
  const bad = pathBad ? pathBad : own && (o.nudges === '' || !o.quiet_days) ? 'Fill in every number.' : own && o.to <= o.from ? 'The last hour comes after the first.' : nums.some(k => v[k] === '') ? 'Fill in every number.' : NUM.some(([, , a, b]) => v[b] <= v[a]) ? 'Off Track has to be more days than Watch.' : !v.states.length || !v.tier1.length || !v.tier2.length ? 'Pick at least one carrier and state in each list.' : ''
  const line = dailyLine(rows)
  const picks = (k, all, label) => <div className="t23-picks" role="group" aria-label={label}>{all.map(x => <button key={x} type="button" aria-pressed={v[k].includes(x)} onClick={() => flip(k, x)}>{x}</button>)}</div>
  return (
    <Drawer open={open} onClose={onClose} title="Status rules" sub="Same for every Team Leader"
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!!bad || busy} onClick={() => onSave(v, paths ? Object.fromEntries(Object.entries(w).filter(([k]) => k !== 'course_days')) : null, own ? o : null)}>Save</button>{bad && <span className="t23-ask" role="alert">{bad}</span>}</>}>
      <div className="t23-p t23-rules" data-tracker-rules>
        <section className="t23-sec"><div className="t23-rule is-head"><span className="tp-grow" /><small>Watch</small><small>Off Track</small></div>
          {NUM.map(([label, sub, a, b]) => <div key={a} className="t23-rule"><span className="tp-grow"><b>{label}</b><small>{sub}</small></span>{n(a, `${label}, Watch`)}{n(b, `${label}, Off Track`)}</div>)}
          <div className="t23-rule"><span className="tp-grow"><b>Same step</b><small>days in any other step, 0 is off</small></span>{n('same_step', 'Same step, Watch')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Close rate goal</b><small>under it is Watch, %</small></span>{n('close_goal', 'Close rate goal')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Calls before it counts</b><small>fewer calls than this, no Watch</small></span>{n('close_min_calls', 'Calls before the close rate counts')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Only carriers they still need</b><small>an extra carrier waiting won’t flag them</small></span><Switch on={v.carriers_needed_only} onChange={x => set({ carriers_needed_only: x })} label="Only carriers they still need" /></div>
        </section>
        {own && <OwnRules v={o} set={x => setO(y => ({ ...y, ...x }))} />}
        {paths && <section className="t23-sec" data-path-rules><h3>Course and their own page</h3>
          {PATH_NUM.map(([label, sub, a, b]) => <div key={a} className="t23-rule"><span className="tp-grow"><b>{label}</b><small>{sub}</small></span>{pn(a, `${label}, first`)}{pn(b, `${label}, second`)}</div>)}
          {PATH_ONE.map(([label, sub, k]) => <div key={k} className="t23-rule"><span className="tp-grow"><b>{label}</b><small>{sub}</small></span>{pn(k, label)}<i /></div>)}
          <Field label="Course link" hint="The “Open the course” button on their page. Blank hides it."><input className="tp-input" type="url" placeholder="https://" value={w.course_link} onChange={e => setW(x => ({ ...x, course_link: e.target.value.trim() }))} /></Field>
        </section>}
        <section className="t23-sec"><h3>Tier 1 carriers</h3>{picks('tier1', CARRIERS, 'Tier 1 carriers')}</section>
        <section className="t23-sec"><h3>Tier 2 carriers</h3>{picks('tier2', CARRIERS, 'Tier 2 carriers')}</section>
        <section className="t23-sec"><h3>“Partial” counts as done</h3>{picks('partial_counts', CARRIERS, 'Partial counts as done')}</section>
        <section className="t23-sec"><h3>Lead states ({v.states.length})</h3>{picks('states', PICK_STATES, 'Lead states')}
          <div className="t23-rule"><span className="tp-grow"><b>States to start</b>{paths && <small>Shown on their page too</small>}</span>{n('states_now', 'States to start')}</div>
          <div className="t23-rule"><span className="tp-grow"><b>States within 30 days</b>{paths && <small>Shown on their page too</small>}</span>{n('states_later', 'States within 30 days')}</div></section>
        {admin && <section className="t23-sec"><h3>Discord</h3>
          <div className="t23-rule"><span className="tp-grow"><b>One daily line in leaders-chat</b><small>{line ? `“${line}” with a link here` : 'Nothing to say today, so nothing would post'}. Agents never get a message.</small></span>
            <Switch on={v.discord_daily} onChange={x => set({ discord_daily: x })} label="One daily line in leaders-chat" /></div></section>}
        {admin && <AthenaAdmin real={real} />}
      </div>
    </Drawer>
  )
}
