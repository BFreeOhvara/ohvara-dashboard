import { useId, useState } from 'react'
import { ChevronDown, Crown } from 'lucide-react'
import { PillTabs } from './kit'
import { BottomSheet } from './m/AppKit'
import { ap, PERIODS, periodWord, sparkPoints } from '../lib/team1120'
import { apShort } from '../lib/team1230'

// P1230 — the team's numbers, the same on every Team tab. Desktop: one slim card (the list card's glass) with AP and its
// trend, Sales, Appointments, Active now, Top agent, and the time filter on the right. Phone: one line (period, AP,
// sales, appts); tapping it slides up everything else, the filter included.
const span = p => (p === 'all' ? 'Last 12 months' : p === 'month' ? 'Last 30 days' : 'Last 7 days')
const PERIOD_ITEMS = PERIODS.map(([key, label]) => ({ key, label: key === 'today' ? label : label.replace('This ', '').replace(/ time$/, '').replace(/^./, c => c.toUpperCase()), title: label }))
const plural = (n, w) => `${w}${n === 1 ? '' : 's'}`

const Time = ({ period, onPeriod }) => <PillTabs label="Time" className="fx-ptabs t69-when t30-when" itemClass="fx-ptab" value={period} onChange={onPeriod} items={PERIOD_ITEMS} />

function Numbers({ s, full }) {
  const { tot, spark, activeNow, agents, top, period } = s
  const pw = periodWord(period)
  return (
    <dl className={`t30-nums${full ? ' is-full' : ''}`} aria-label={`Whole team, ${pw}`} data-period={period}>
      <div className="is-ap">
        <dt>AP</dt><dd className="tp-money" data-kpi="ap">{ap(tot.ap)}</dd>
        <span className="t30-trend"><small>{span(period)}</small>
          <svg className="t30-spark" viewBox="0 0 120 36" preserveAspectRatio="none" role="img" aria-label={`AP trend, ${span(period).toLowerCase()}`} data-spark={spark.length}><polyline points={sparkPoints(spark)} fill="none" /></svg></span>
      </div>
      <div><dt>Sales</dt><dd data-kpi="sales">{tot.sales}</dd></div>
      <div><dt>Appointments</dt><dd data-kpi="appointments">{tot.appointments}</dd></div>
      <div><dt>Active now</dt><dd data-kpi="active">{activeNow}<small> of {agents}</small></dd></div>
      <div className="is-top" data-top-agent={top?.agent_id || ''}>
        <dt><Crown size={13} aria-hidden="true" />Top agent</dt>
        {top ? <dd><b>{top.name}</b><small><span className="tp-money">{ap(top.ap)}</span> AP · {top.sales} {plural(top.sales, 'sale')}</small></dd>
          : <dd><b>Nobody yet</b><small>The first sale {pw === 'all time' ? '' : `${pw} `}takes the crown.</small></dd>}
      </div>
    </dl>
  )
}

const NoAp = ({ n }) => (n > 0 ? <p className="t30-noap" data-no-ap={n}><b className="tm-mono">{n}</b> {n === 1 ? 'sale has' : 'sales have'} no AP yet, so {n === 1 ? 'it counts' : 'they count'} as $0. Agents add it from the lead.</p> : null)

export default function TeamStats({ s, onPeriod, phone }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const { tot, period } = s
  if (!phone) {
    return (
      <section className="fx-tile t30-stats" aria-label="Team numbers" data-team-stats>
        <Numbers s={s} /><Time period={period} onPeriod={onPeriod} /><NoAp n={tot.noAp} />
      </section>
    )
  }
  const word = PERIODS.find(([k]) => k === period)?.[1] || ''
  return (
    <>
      <button type="button" className="fx-tile t30-line" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} data-team-line data-period={period}
        aria-label={`${word}: ${ap(tot.ap)} AP, ${tot.sales} ${plural(tot.sales, 'sale')}, ${tot.appointments} ${plural(tot.appointments, 'appointment')}. All team numbers`}>
        <span className="is-when">{word}</span>
        <span><b className="tp-money">{apShort(tot.ap)}</b> AP</span>
        <span><b>{tot.sales}</b> {plural(tot.sales, 'sale')}</span>
        <span><b>{tot.appointments}</b> {plural(tot.appointments, 'appt')}</span>
        <ChevronDown size={17} aria-hidden="true" />
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} label="Team numbers" className="t30-sheet">
        <div id={id} data-team-stats>
          <p className="ma-sheet-t">Team numbers</p>
          <Time period={period} onPeriod={onPeriod} />
          <Numbers s={s} full />
          <NoAp n={tot.noAp} />
        </div>
      </BottomSheet>
    </>
  )
}
