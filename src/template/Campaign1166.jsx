// P1166 (Brayden, Dec 12) — the Overview's hero follows what the agent pays for (campaignWeek1166.js):
//   CampaignBody  the Dialer + Text campaign's week: six numbers and a chart by week (pick the line in the corner)
//   ModeSwitch    Fresh leads · Dialer + Text, when the agent has both (one card, two views)
//   StartCard     nothing on yet: upload a first list, or start the Dialer + Text campaign (desktop and phone)
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Upload, PhoneOutgoing, ChevronRight, MessageSquareText, Flame, Check, ArrowRight } from 'lucide-react'
import Chart from './Chart'
import { Select } from './Select'
import { PillTabs, useAccount } from './kit'
import { useDialerSide } from './data'
import { useTier } from './tier1169'
import { PLAN_NAME, weekCents, includesLine, extraLine } from '../lib/dialer.js'
import { paths } from './paths'
import { CAMPAIGN_SERIES, chartRows, chartMode, dayRows } from './campaignWeek1166.js'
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
// P1175: the chart always shows (never "fills in week by week"): under 2 finished weeks, this week by day (`days`,
// my_campaign_days: real days so far, 0 for the days ahead, so the line drops and runs flat to Sunday); then by week.
export function CampaignBody({ weeks, days = [], now }) {
  const [line, setLine] = useState(LINES[0])
  const series = CAMPAIGN_SERIES.find(x => x.label === line) || CAMPAIGN_SERIES[0]
  const by = chartMode(weeks)
  const rows = by === 'weeks' ? chartRows(weeks) : dayRows(days)
  const per = by === 'weeks' ? 'week' : 'day'
  return (
    <div className="cw-body" data-by={by}>
      <CampaignStats s={now} />
      <div className="fx-key">
        <span><i className="is-line" />{series.label} per {per}{by === 'days' && ', this week'}</span>
        <span className="fx-key-range"><Select label="Line shown" className="fx-wkf" value={line} onChange={setLine} options={LINES} /></span>
      </div>
      <Chart kind="area" data={rows} series={[{ ...series, color: 'var(--ox-1)' }]} legend={false} height={168} className="fx-dchart is-stretch"
        label={`${series.label} per ${per}: ${rows.map(r => `${r.name} ${r[series.key]}`).join(', ')}.`} />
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

// P1169 (Brayden: "it works but looks lackluster") — nothing on yet: a welcome line, the three steps as picture cards
// (upload your first list -> texts go out -> call your hot leads), what the Dialer + Text campaign includes and its price
// at their tier, and two clear buttons. Same card on the phone, stacked.
const STEPS = [
  { key: 'upload', Icon: Upload, tone: 'sky', title: 'Upload your first list', line: 'Your own leads, from a file or a sheet. Any size.' },
  { key: 'texts', Icon: MessageSquareText, tone: 'butter', title: 'Texts go out', line: 'We text every lead for you and sort out who replies.' },
  { key: 'call', Icon: Flame, tone: 'apricot', title: 'Call your hot leads', line: 'The Dialer rings them. You only talk to people who pick up.' },
]
const TIER_WORD = { house: 'Our team price', agency: 'Agency price', public: null }

export function StartCard({ phone = false, i = 0, className = '' }) {
  const account = useAccount()
  const tier = useTier()
  const { data: d } = useDialerSide().useDialer()
  const price = d?.price && Object.keys(d.price).length ? d.price : { agency: tier === 'agency', team: tier === 'house' }
  const week = Math.round(weekCents(price) / 100)
  const first = String(account?.name || '').trim().split(/\s+/)[0]
  return (
    <section className={`${phone ? 'ma-glass ma-rise' : 'fx-tile'} cw-start gs69${phone ? ' is-phone' : ''} ${className}`.trim()} style={{ '--i': i }} aria-label="Get started" data-start-card>
      <header className="gs69-h">
        <h2>{first ? `Welcome, ${first}.` : 'Welcome.'} Let{'\u2019'}s get your first leads talking.</h2>
        <p>Three steps. Your numbers show up here as soon as the first texts go out.</p>
      </header>
      <ol className="gs69-steps" aria-label="How it works">
        {STEPS.map(({ key, Icon, tone, title, line }, n) => (
          <li key={key} className={`gs69-step is-${tone}`} data-step={key}>
            <span className="gs69-ic" aria-hidden="true"><Icon size={22} /><b className="tp-num">{n + 1}</b></span>
            <b>{title}</b><small>{line}</small>
            {n < STEPS.length - 1 && <ArrowRight size={16} aria-hidden="true" className="gs69-arrow" />}
          </li>
        ))}
      </ol>
      <div className="gs69-plan" data-dialer-price={week}>
        <div className="gs69-plan-h">
          <span className="tp-grow"><b>{PLAN_NAME}</b>{TIER_WORD[tier] && <small className="gs69-tier">{TIER_WORD[tier]}</small>}</span>
          <span className="gs69-price"><b className="tp-money">${week}</b><small>/week</small></span>
        </div>
        <ul>
          <li><Check size={14} aria-hidden="true" />{includesLine(price)}</li>
          <li><Check size={14} aria-hidden="true" />Uploading your own leads is included</li>
          <li><Check size={14} aria-hidden="true" />{extraLine(price)}</li>
          <li><Check size={14} aria-hidden="true" />No setup fee. Cancel any time</li>
        </ul>
      </div>
      <div className="gs69-acts">
        <Link to={importLink()} className="tp-primary fx-accent" data-start="upload"><Upload size={16} aria-hidden="true" />Upload your first list</Link>
        <Link to={paths.dialer()} className="tp-btn ov-ghost" data-start="dialer"><PhoneOutgoing size={16} aria-hidden="true" />Start the {PLAN_NAME}<ChevronRight size={15} aria-hidden="true" /></Link>
      </div>
    </section>
  )
}
