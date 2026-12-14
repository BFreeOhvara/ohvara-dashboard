// P1166 (Brayden, Dec 12) — the Overview's hero follows what the agent pays for (campaignWeek1166.js):
//   CampaignBody  the Dialer + Text campaign's week: six numbers and a chart by week (pick the line in the corner)
//   ModeSwitch    Fresh leads · Dialer + Text, when the agent has both (one card, two views)
//   StartCard     nothing on yet: upload a first list, or start the Dialer + Text campaign (desktop and phone)
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Upload, PhoneOutgoing, ChevronRight } from 'lucide-react'
import Chart from './Chart'
import { Select } from './Select'
import { PillTabs } from './kit'
import { paths } from './paths'
import { CAMPAIGN_SERIES, chartRows, hasActivity } from './campaignWeek1166.js'
import './campaign1166.css'

const importLink = () => `${paths.leads()}?react=1`

// The six numbers for one week (the running one by default).
export function CampaignStats({ s, className = '' }) {
  const rows = [
    ['texts', s.texts.toLocaleString('en-US'), 'texts sent'],
    ['hot', `${s.replies} · ${s.hot}`, 'replies · hot leads'],
    ['dials', s.dials.toLocaleString('en-US'), 'calls made'],
    ['rate', s.rate == null ? '–' : `${s.rate}%`, 'connect rate'],
    ['booked', s.booked, 'appointments booked'],
    ['hours', `${s.hours} of ${s.included}`, 'Dialer hours used'],
  ]
  return (
    <ul className={`cw-stats ${className}`.trim()} aria-label="This week">
      {rows.map(([k, v, label]) => <li key={k} data-stat={k}><b className="tp-num">{v}</b><small>{label}</small></li>)}
    </ul>
  )
}

const LINES = CAMPAIGN_SERIES.map(x => x.label)
// The Dialer + Text week and its chart. `weeks` from my_campaign_weeks (the running week last); `now` = weekStats.
export function CampaignBody({ weeks, now }) {
  const [line, setLine] = useState(LINES[0])
  const series = CAMPAIGN_SERIES.find(x => x.label === line) || CAMPAIGN_SERIES[0]
  const rows = chartRows(weeks)
  return (
    <div className="cw-body">
      <CampaignStats s={now} />
      <div className="fx-key">
        <span><i className="is-line" />{series.label} per week</span>
        <span className="fx-key-range"><Select label="Line shown" className="fx-wkf" value={line} onChange={setLine} options={LINES} /></span>
      </div>
      {rows.length > 1 && hasActivity(weeks)
        ? <Chart kind="area" data={rows} series={[{ ...series, color: 'var(--ox-1)' }]} legend={false} height={168} className="fx-dchart is-stretch"
            label={`${series.label} per week: ${rows.map(r => `${r.name} ${r[series.key]}`).join(', ')}.`} />
        : <p className="fx-calm cw-none" data-empty="campaign-weeks">Your chart fills in week by week as your campaign runs.</p>}
    </div>
  )
}

// Fresh leads · Dialer + Text, for an agent with both.
export function ModeSwitch({ value, onChange }) {
  return (
    <PillTabs label="Show" className="fx-ptabs cw-switch" itemClass="fx-ptab" value={value} onChange={onChange}
      items={[{ key: 'fresh', label: 'Fresh leads' }, { key: 'dialer', label: 'Dialer + Text' }]} />
  )
}

// Nothing on yet: two ways to start, in place of an empty zero chart.
function StartRow({ phone, to, icon: Icon, title, sub }) {
  return (
    <Link to={to} className={phone ? 'ma-trow cw-go' : 'fx-mrow cw-go'}>
      <span className="cw-ic" aria-hidden="true"><Icon size={18} /></span>
      <span className="tp-grow"><b>{title}</b><small>{sub}</small></span>
      <ChevronRight size={16} aria-hidden="true" />
    </Link>
  )
}

export function StartCard({ phone = false, i = 0, className = '' }) {
  return (
    <section className={`${phone ? 'ma-glass ma-rise' : 'fx-tile'} cw-start ${className}`.trim()} style={{ '--i': i }} aria-label="Get started" data-start-card>
      <header className={phone ? 'ma-h2' : 'fx-tile-h'}>
        <span className="tp-grow"><h2>Get started</h2><p>Pick one to see your numbers here.</p></span>
      </header>
      <StartRow phone={phone} to={importLink()} icon={Upload} title="Upload your first list" sub="Your own leads, from a file or a sheet. We text every one for you" />
      <StartRow phone={phone} to={paths.dialer()} icon={PhoneOutgoing} title="Start the Dialer + Text campaign" sub="We call and text your leads; you only talk to the ones who pick up" />
    </section>
  )
}

