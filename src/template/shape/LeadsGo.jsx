import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Sprout } from 'lucide-react'
import Chart from '../Chart'
import { CampaignBody } from '../Campaign1166'
import { Drawer, Seg } from '../kit'
import { Select } from '../Select'
import { rangeWords } from '../spendPlan'
import { useCampaign } from '../useCampaign1166'
import { useDeliveredPace } from '../useDeliveredPace'
import { useProducts } from '../useProducts'
import { Dot } from './bits'
import { leadGroups } from './leadCount'
import { KINDS, monthsOf } from './months.js'
import { Btn } from './ui'
import { useToday } from './useToday'
import Worked from './Worked'

// P1302 — how their leads go, one tap deeper on Leads (it was on Overview). /leads?open=go
export default function LeadsGo({ open, onClose, spend = null }) {
  const today = useToday()
  return <Drawer open={open} onClose={onClose} title="How your leads go"><Leads today={today} />{spend && <div className="nw-foot nw-foot-b"><Btn icon={Sprout} onClick={spend.open} data-fresh>{spend.words}</Btn></div>}</Drawer>
}
// How the leads are going: worked by month, what came in for what they spend, and calls and texts.
const WEEKS = [4, 8, 12], words = n => `Last ${n} weeks`, LINE = [{ key: 'v', label: 'Came in', color: 'var(--nl-blue)' }]
function Leads({ today }) {
  const { mode, weeks, days, now } = useCampaign(), { wk, dl, chart, last } = useDeliveredPace(), { has } = useProducts(), [pick, setPick] = useState('worked'), [span, setSpan] = useState(8), by = leadGroups(today), m = monthsOf(by)
  const past = (chart.past || []).slice(-span), byDay = (chart.past || []).length < 2, data = byDay ? (chart.days || []).map(([d, v, ahead]) => ({ name: d, full: d, v: ahead ? 0 : v })) : past.map(([d, v]) => ({ name: d, full: `Week of ${d}`, v }))
  const ways = [today.leads.length > 0 && { key: 'worked', label: 'Worked' }, has('leads') && { key: 'fresh', label: 'Came in' }, (mode === 'dialer' || mode === 'both') && { key: 'dialer', label: 'Calls and texts' }].filter(Boolean), view = ways.some(x => x.key === pick) ? pick : ways[0]?.key
  if (!view) return null
  return (
    <div className="nw-leadcard">
      {ways.length > 1 && <Seg role="radiogroup" label="Show" className="nw-seg" value={view} onChange={setPick} options={ways} />}
      {view === 'worked' && <><span className="nw-fig">{m.total}</span><p className="nw-quiet"><span className={m.more >= 0 ? 'nw-up' : 'nw-down'}>{Math.abs(m.more)} {m.more >= 0 ? 'more' : 'fewer'}</span> than the 8 months before</p>
        <Worked m={m} /><ul className="nw-leg" aria-label="Where your leads stand">{KINDS.map(([k, l, c]) => <li key={k}><Link to={`/leads?tab=${k}`} data-mix={k}><Dot color={c} />{l} <b className="tp-num">{by[k]}</b></Link></li>)}<li><Link to="/leads?tab=not_interested" data-mix="not_interested"><Dot color="gray" />Not interested <b className="tp-num">{by.not_interested}</b></Link></li></ul></>}
      {view === 'fresh' && <><span className="nw-fig" aria-label={`${dl.total} came in this week`}>{dl.total}</span><p className="nw-quiet">this week: {dl.booked} booked, {dl.live} live</p><div className="nw-chart">
        {!byDay && <Select label="Weeks shown" className="nw-sel" search={false} value={words(span)} onChange={v => setSpan(Number(v.match(/\d+/)[0]))} options={WEEKS.map(words)} />}
        <Chart kind="area" data={data} series={LINE} legend={false} height={230} className="nw-area" band={byDay ? null : { lo: wk.low, hi: wk.high }} label={`Leads that came in, by ${byDay ? 'day' : 'week'}: ${data.map(r => `${r.name} ${r.v}`).join(', ')}.`} />
        <p className="nw-hint">About {rangeWords(wk)} a week at your spend.{last ? ` Last week: ${last.replace(' · ', ', ')}.` : ''} <Link to="/leads?spend=1">Change your spend</Link></p>
      </div></>}
      {view === 'dialer' && <CampaignBody weeks={weeks} days={days} now={now} />}
    </div>
  )
}
