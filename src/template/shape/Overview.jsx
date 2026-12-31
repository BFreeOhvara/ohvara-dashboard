import { oldCallTo } from '../../lib/oldCall1281.js'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, PhoneCall } from 'lucide-react'
import { NextStep } from '../Own1245'
import { SavingLine } from '../Saving1240'
import { PastNews, TeamNews } from '../Announce1242'
import { GoLiveNote } from '../GoLive1135'
import { AddLeadsCard } from '../Products955'
import { FreshLeadsCard } from '../FreshLeads1119'
import { AllClear } from '../AllClear'
import Chart from '../Chart'
import { CampaignBody, StartCard } from '../Campaign1166'
import { useCampaign } from '../useCampaign1166'
import { useDeliveredPace } from '../useDeliveredPace'
import { useProducts } from '../useProducts'
import { countByStatus } from '../agentView'
import { LANES } from '../stages'
import { rangeWords } from '../spendPlan'
import { Select } from '../Select'
import { Seg } from '../kit'
import { useTeamPage, useTeamTab } from '../useTeamPage'
import { useTeamPlace } from '../useDeals1282'
import { DealButton } from '../SubmitDeal1282'
import { agoText } from '../hotList1181'
import { ap } from '../../lib/team1120'
import { dayLabel, timeLabel, clockNow } from '../leadLifecycle'
import { BoardCard } from './Board'
import { callOf } from './callOf'
import { Asking, CallBtn, Group, Row } from './people'
import { useWork } from './useWork'
import { Btn, Card, Page } from './ui'
import { short, dollars } from './book.js'
import { useBook } from './useBook'
import { boardOf, useMySales, useTeamNow, withMine } from './useTeamNow'
import { useToday } from './useToday'
import { usePhone } from '../m/phone'
import { CALL } from './where'
import MyCalls from './MyCalls'
import { useCarriers, useInAgency } from './useAgency'

// P1293 — Overview answers one question: what do I do now. On the left everybody who's waiting on them today, in order, each with its one
// button. A deal is one tap from here, like it was. On the right the week in a few numbers, the leaderboard and how the leads are coming in. It joins Next up, Your to-dos, the live calls to
// mark, the week strip, Hot leads, the clients who need them, the lead mix and "Delivered this week", which showed the same people up to
// three times.
const MOST = 5
export default function Overview() {
  const phone = usePhone(), today = useToday(), book = useBook(), w = useWork(today), team = useTeamTab(), { fresh, mode } = useCampaign(), start = mode === 'none' && today.leads.length === 0
  return (
    <Page title="Overview" className="nw-over">
      <NextStep phone={phone} /><SavingLine phone={phone} /><TeamNews phone={phone} />
      {start && <StartCard phone={phone} />}
      <div className="nw-two">
        <Today today={today} book={book} w={w} bare={start} />
        <aside className="nw-side is-flat" aria-label="Your numbers">
          {team.show && <TeamCard />}
          <Week book={book} />
          {team.show ? null : <MemberBoard />}
          {!start && <Leads leads={today.leads} />}
          <GoLiveNote />
          {fresh ? <FreshLeadsCard /> : <AddLeadsCard compact />}
          <PastNews phone={phone} />
        </aside>
      </div>
      {w.ui}
    </Page>
  )
}

function Today({ today, book, w, bare }) {
  const { call, result, later, rx } = today, needs = book.needs, first = call.find(r => r.kind !== 'ringing')?.key || (call.length ? null : result[0]?.key), empty = !call.length && !result.length && !later.length && !needs.length && !book.checks.length
  if (empty && bare) return null
  const cut = (l, to, word) => (l.length > MOST ? <li className="nw-row is-all"><Link to={to} className="nw-more">See all {l.length} {word}</Link></li> : null)
  return (
    <Card title="Today" className="nw-today" aside={<><Link className="nw-more" to="/calendar">{dayLabel(clockNow())}</Link><DealButton className="tp-btn ov-ghost nw-b" /></>}>
      {empty && <div className="nw-clear"><AllClear title="Nobody’s waiting on you" line="People to call, results to mark and clients who need you show here." /><Btn blue icon={PhoneCall} to={CALL} data-start-calling>Start calling</Btn></div>}
      {call.length > 0 && <Group title="Call now" n={call.length} data-group="call">
        {call.slice(0, MOST).map(r => (r.kind === 'hot'
          ? <Row key={r.key} name={r.name} tone="warn" line={`“${r.line}”`} when={agoText(r.at)} onOpen={() => w.read(r.hot)} open={`Read ${r.name}’s text`} data-kind="hot"><CallBtn {...callOf(r, rx)} name={r.name} blue={r.key === first} /></Row>
          : <Row key={r.key} to={`/leads/${r.id}`} name={r.name} tone={r.kind === 'ringing' ? 'warn' : 'blue'} line={[r.line, r.kind !== 'asked' && r.place].filter(Boolean).join(' · ')} data-kind={r.kind}>{r.kind === 'ringing' ? <span className="nw-now">Ringing now</span> : <CallBtn {...callOf(r, rx)} name={r.name} blue={r.key === first} />}</Row>))}
        {cut(call, '/leads', 'to call')}
      </Group>}
      {result.length > 0 && <Group title="How did it go?" n={result.length} data-group="result">
        {result.slice(0, MOST).map(r => <Asking key={r.key} r={r} w={w} blue={r.key === first} />)}
        {cut(result, '/leads', 'to mark')}
      </Group>}
      {(needs.length > 0 || book.checks.length > 0) && <Group title="Your clients" n={needs.length + (book.checks.length ? 1 : 0)} data-group="clients">
        {needs.slice(0, MOST).map(r => <Row key={r.id} to={r.to} name={r.name} tone="warn" line={r.why}><ChevronRight size={18} aria-hidden="true" className="nw-chev" /></Row>)}
        {book.checks.length > 0 && <li className="nw-row is-ask"><Link to="/clients?show=needs" className="nw-cover" aria-label="Say if these payments went through" /><span className="nw-n tp-num" aria-hidden="true">{book.checks.length}</span><span className="nw-row-t"><b>Did {book.checks.length === 1 ? 'this payment' : 'these payments'} go through?</b><small>{book.checks.slice(0, 2).map(c => c.who).join(', ')}{book.checks.length > 2 ? ` and ${book.checks.length - 2} more` : ''}</small></span><span className="nw-row-e"><ChevronRight size={18} aria-hidden="true" className="nw-chev" /></span></li>}
        {cut(needs, '/clients?show=needs', 'clients')}
      </Group>}
      {later.length > 0 && <Group title="Later today" n={later.length} data-group="later">
        {later.slice(0, MOST).map(r => <Row key={r.key} to={r.old ? oldCallTo(r.old) : r.client ? `/clients/${r.id}` : `/leads/${r.id}`} name={r.name} tone={r.client ? 'teal' : 'blue'} line={[r.line, r.place].filter(Boolean).join(' · ')} when={timeLabel(r.at)} />)}
      </Group>}
    </Card>
  )
}

// Today and the week in a few lines, each one opening what's behind it.
function Week({ book }) {
  const { week } = useMySales(), next = book.days.find(d => d.on >= book.today), n = book.waiting.length, inside = useInAgency(), carriers = useCarriers()
  const rows = [
    ['sold', '/clients', 'Sold this week', week.sales ? <>{week.sales} {week.sales === 1 ? 'deal' : 'deals'}, <span className="tp-money">{ap(week.ap)}</span> AP</> : 'None yet'],
    ['pay', '/pay?view=pay', 'Next pay day', next ? <><span className="tp-money">{dollars(next.n)}</span> {short(next.on)}</> : 'Nothing coming yet'],
    ['waiting', '/clients?show=waiting', 'Sold, not in force yet', n ? `${n} ${n === 1 ? 'client' : 'clients'}` : 'None'],
    inside && ['carriers', '/carriers', 'Your carriers', carriers.line],
  ].filter(Boolean)
  return (
    <Card title="Your numbers">
      <ul className="nw-rows nw-facts">{inside && <MyCalls />}{rows.map(([k, to, label, v]) => <li key={k} className="nw-row"><Link to={to} className="nw-cover" aria-label={label} data-week={k} /><span className="nw-row-t">{label}</span><b>{v}</b></li>)}</ul>
    </Card>
  )
}

// An agent on a team: the top three and their own place.
function MemberBoard() {
  const { board } = useTeamPlace(), mine = useMySales()
  const rows = useMemo(() => (board ? boardOf(withMine(board.rows, mine), board.period) : []), [board, mine])
  return board ? <BoardCard rows={rows} period={board.period} to={`/team?period=${board.period}`} /> : null
}

// A Team Leader: who's off track first, then who's on a call and who just applied. Every line opens that person.
function TeamCard() { const page = useTeamPage(); return page.data ? <TeamNow page={page} /> : null }
function TeamNow({ page }) {
  const t = useTeamNow(page, 'week'), rank = boardOf(t.everyone, 'week'), fresh = t.rec.badge || 0
  return (
    <>
      <Card title="Your team" aside={<Link to="/team" className="nw-more">See everybody</Link>} data-team-card>
        {t.off.length > 0 ? <Group title="Off track" n={t.off.length}>{t.off.slice(0, 3).map(p => <Row key={p.id} to={`/team?person=${encodeURIComponent(p.id)}`} name={p.name} tone="warn" line={p.reason} data-off={p.id}><ChevronRight size={18} aria-hidden="true" className="nw-chev" /></Row>)}</Group>
          : <p className="nw-quiet">Nobody’s off track.</p>}
        <ul className="nw-rows nw-facts nw-under">
          {t.onCall.length > 0 && <li className="nw-row"><Link to={`/team?person=${encodeURIComponent(t.onCall[0].agent_id)}`} className="nw-cover" aria-label="Who’s on a call" /><span className="nw-row-t">On a call now</span><b>{t.onCall.length === 1 ? t.onCall[0].name : t.onCall.length}</b></li>}
          {t.house && <li className="nw-row"><Link to="/team?tab=recruit" className="nw-cover" aria-label="Open Recruiting" data-recruits /><span className="nw-row-t">New people who applied</span><b>{fresh || 'None'}</b></li>}
        </ul>
      </Card>
      <BoardCard rows={rank} period="week" to="/team?tab=board&period=week" />
    </>
  )
}

// How the leads are coming in, and where they all stand. One card: it was "Delivered this week", the Dialer's week and Lead mix.
const WEEKS = [4, 8, 12], words = n => `Last ${n} weeks`, LINE = [{ key: 'v', label: 'Delivered', color: 'var(--ox-1)' }]
function Leads({ leads }) {
  const { mode, weeks, days, now } = useCampaign(), { wk, dl, chart, last } = useDeliveredPace(), { has } = useProducts(), [pick, setPick] = useState('fresh'), [span, setSpan] = useState(8)
  const by = countByStatus(leads), lanes = LANES.map(l => ({ ...l, n: by[l.key] || 0 })), most = Math.max(1, ...lanes.map(l => l.n)), view = mode === 'both' ? pick : mode === 'dialer' ? 'dialer' : 'fresh', past = (chart.past || []).slice(-span), byDay = (chart.past || []).length < 2
  const data = byDay ? (chart.days || []).map(([d, v, ahead]) => ({ name: d, full: d, v: ahead ? 0 : v })) : past.map(([d, v]) => ({ name: d, full: `Week of ${d}`, v })), any = has('leads') || mode === 'dialer' || mode === 'both'
  if (!leads.length && !any) return null
  return (
    <Card title="Your leads" className="nw-leadcard" aside={view === 'fresh' && !byDay && <Select label="Weeks shown" className="nw-sel" search={false} value={words(span)} onChange={v => setSpan(Number(v.match(/\d+/)[0]))} options={WEEKS.map(words)} />}>
      {mode === 'both' && <Seg role="radiogroup" label="Show" className="nw-seg" value={view} onChange={setPick} options={[{ key: 'fresh', label: 'Fresh leads' }, { key: 'dialer', label: 'Calls and texts' }]} />}
      <div className="nw-leadcard-b">
        {any && <div className="nw-chart">
          {view === 'dialer' ? <CampaignBody weeks={weeks} days={days} now={now} /> : <>
            <div className="nw-chart-h"><b className="tp-num" aria-label={`${dl.total} came in this week`}>{dl.total}</b><span><b>came in this week</b><small>{dl.booked} booked, {dl.live} live</small></span></div>
            <Chart kind="area" data={data} series={LINE} legend={false} height={132} className="nw-area" band={byDay ? null : { lo: wk.low, hi: wk.high }}
              label={`Leads that came in, by ${byDay ? 'day' : 'week'}: ${data.map(r => `${r.name} ${r.v}`).join(', ')}.`} />
            <p className="nw-hint">About {rangeWords(wk)} a week at your spend.{last ? ` Last week: ${last.replace(' · ', ', ')}.` : ''}</p>
          </>}
        </div>}
        <ul className="nw-mix" aria-label="Where your leads stand">
          {lanes.map(l => <li key={l.key} className={`is-${l.tone}`}><Link to={`/leads?tab=${l.key}`} data-mix={l.key}><span>{l.label}</span><i aria-hidden="true"><em style={{ width: `${(l.n / most) * 100}%` }} /></i><b className="tp-num">{l.n}</b></Link></li>)}
        </ul>
      </div>
    </Card>
  )
}
