// P1212 (Brayden, Dec 19) — Leads › Outreach: "group the Dialer and Message campaigns into one page that has a filter".
// One tab, a filter at the top (All · Calls · Texts), and the campaign list at the bottom of every view, narrowed by the
// filter. All = one Today row for calls and texts, this week's usage, and what needs the agent now. Calls = the Dialer
// exactly as P1011 left it (DialerBody). Texts = the text side (today's sends and replies, the week's texts). The
// product names stay "Dialer" and "Text campaign"; only the tab is Outreach. Same component on the desktop and in the
// phone app (phone: the filter is a sticky segmented control and Start dialing is full width).
import { Layers, PhoneOutgoing, MessageSquareText, PhoneCall, Flame, Plus, Upload, MessagesSquare, ChevronRight, Radio, Clock3, Timer, BadgeCheck, MessageSquareReply, Send } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { LogoWait } from '../components/shared/Loader'
import { PillTabs } from './kit'
import { useDialerSide, useReactivation } from './data'
import { useOptionalAuth } from '../hooks/authContext.js'
import { DialerBody, DialerUsageBanner, Offer } from './Dialer'
import { ReactivationCards } from './Reactivate'
import { CenterEmpty } from './Hot1181'
import { OUTREACH_FILTERS, pickOutreachFilter, readFilter, keepFilter, inFilter, todayRow, usageRow, needsNow } from './outreachLogic1212.js'
import { PLAN_NAME, TEXTS_SOON } from '../lib/dialer.js'
import './outreach1212.css'

const ICON = { all: Layers, calls: PhoneOutgoing, texts: MessageSquareText }
const TILE = { dials: [PhoneOutgoing, 'blue'], connects: [PhoneCall, 'teal'], talk: [Timer, 'violet'], texts: [Send, 'blue'], replies: [MessageSquareReply, 'teal'], sold: [BadgeCheck, 'green'] }
const HINT = {
  all: 'Every list you imported. Pick Calls, Texts or Both on each one.',
  calls: 'The campaigns we call: set to Calls or Both.',
  texts: 'The campaigns we text: set to Texts or Both.',
}

function useOutreachFilter() {
  const [params, setParams] = useSearchParams()
  const auth = useOptionalAuth()
  const uid = auth?.user?.id || auth?.profile?.id || null
  const show = pickOutreachFilter(params, readFilter(uid))
  const pick = k => {
    keepFilter(uid, k)
    setParams(prev => { const p = new URLSearchParams(prev); p.set('tab', 'outreach'); p.set('show', k); p.delete('react'); return p }, { replace: true })
  }
  return [show, pick]
}

export default function Outreach({ phone = false, onImport, onHot }) {
  const [show, pick] = useOutreachFilter()
  // One fast Dialer read for every filter (the Calls view gets it handed in: no second poll).
  const side = useDialerSide()
  const dial = side.useDialer({ fast: true })
  const d = dial.data
  const rx = useReactivation()
  const { leads: hot = [] } = rx.useHotLeads ? rx.useHotLeads() : { leads: [] }
  const now = needsNow(d, hot)
  const items = OUTREACH_FILTERS.map(([key, label]) => ({ key, label, icon: ICON[key], count: key === 'calls' && now.ready > 0 ? now.ready : key === 'texts' && now.replies > 0 ? now.replies : null }))
  return (
    <section className={`or-page${phone ? ' is-phone' : ''}`} data-show={show} aria-label="Outreach">
      <div className="or-bar">
        <PillTabs fit role="radiogroup" label="Show" className="tp-seg or-seg" itemClass="or-opt" value={show} onChange={pick} items={items} />
      </div>
      {d && !d.unavailable && <DialerUsageBanner data={d} phone={false} />}
      {show !== 'calls' && d?.session && <LiveStrip d={d} onOpen={() => pick('calls')} />}
      {show === 'all' && <AllView d={d} again={dial.refresh} side={side} now={now} onCalls={() => pick('calls')} onHot={onHot} />}
      {/* The Dialer stays mounted on every filter (hidden off Calls), so a call's result pop-up still opens on All or Texts. */}
      <div className="or-calls" hidden={show !== 'calls'}><DialerBody phone={phone} dial={dial} embedded /></div>
      {show === 'texts' && <TextsView d={d} again={dial.refresh} now={now} onHot={onHot} />}
      <Campaigns show={show} phone={phone} onImport={onImport} onAll={() => pick('all')} />
    </section>
  )
}

// A Dialer session is on while the agent looks at All or Texts: one line, and a way back to the call.
function LiveStrip({ d, onOpen }) {
  const talking = d.call?.status === 'connected'
  return (
    <button type="button" className="fx-tile or-live" onClick={onOpen} data-testid="outreach-live">
      <span className="or-live-ic" aria-hidden="true"><Radio size={16} /></span>
      <span className="or-live-t"><b>{talking ? 'You’re on a call' : d.session.status === 'paused' ? 'Your Dialer is paused' : 'Your Dialer is on'}</b><small>{talking && d.call?.name ? d.call.name : 'Open Calls to see it'}</small></span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  )
}

function Tiles({ rows, label }) {
  return (
    <div className="or-tiles" role="list" aria-label={label} data-n={rows.length} style={{ '--n': rows.length }}>
      {rows.map((x, i) => {
        const [Icon, tone] = TILE[x.k] || [Clock3, 'blue']
        return (
          <article role="listitem" key={x.k} className={`fx-tile dl-stat or-tile is-${tone}`} style={{ '--i': i }} data-tile={x.k}>
            <header><span className="dl-stat-ic"><Icon size={15} aria-hidden="true" /></span><span>{x.label}</span></header>
            <b className="dl-stat-v tp-num">{x.v}</b>
          </article>
        )
      })}
    </div>
  )
}

function Usage({ d }) {
  return (
    <section className="or-usage" aria-label="Used this week">
      <header className="dl-sec-h"><b>This week</b><small>{PLAN_NAME}</small></header>
      <div className="or-meters">
        {usageRow(d).map(u => (
          <div key={u.k} className={`fx-tile or-meter is-${u.level}`} data-meter={u.k}>
            <span className="or-meter-l"><b>{u.label}</b><small className="tp-num">{u.line}</small></span>
            {u.level !== 'soon' && <span className="or-bar-t" role="progressbar" aria-label={`${u.label}: ${u.line}`} aria-valuenow={Math.min(100, u.pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.min(100, u.pct)}%` }} /></span>}
          </div>
        ))}
      </div>
    </section>
  )
}

function AllView({ d, again, side, now, onCalls, onHot }) {
  if (!d) return <LogoWait h={260} onRetry={again} />
  const has = !d.unavailable && d.subscription && d.subscription.status !== 'ended'
  return (
    <>
      <section className="or-now" aria-label="Needs you now">
        <button type="button" className="fx-tile or-need is-calls" onClick={onCalls} data-need="ready">
          <span className="or-need-ic" aria-hidden="true"><PhoneOutgoing size={18} /></span>
          <span className="or-need-t"><b className="tp-num">{now.ready.toLocaleString('en-US')}</b><small>{now.ready === 1 ? 'person' : 'people'} ready to call now</small></span>
          <span className="or-need-go">{has ? 'Start dialing' : 'Open Calls'}<ChevronRight size={15} aria-hidden="true" /></span>
        </button>
        <button type="button" className="fx-tile or-need is-texts" onClick={onHot} data-need="replies">
          <span className="or-need-ic" aria-hidden="true"><Flame size={18} /></span>
          <span className="or-need-t"><b className="tp-num">{now.replies.toLocaleString('en-US')}</b><small>{now.replies === 1 ? 'reply' : 'replies'} waiting for you</small></span>
          <span className="or-need-go">Hot leads<ChevronRight size={15} aria-hidden="true" /></span>
        </button>
      </section>
      {!has && !d.unavailable && <Offer d={d} rx={side} />}
      <section className="or-today" aria-label="Today">
        <header className="dl-sec-h"><b>Today</b><small>Calls and texts together</small></header>
        <Tiles rows={todayRow(d)} label="Today, calls and texts" />
      </section>
      {has && <Usage d={d} />}
    </>
  )
}
function TextsView({ d, again, now, onHot }) {
  if (!d) return <LogoWait h={260} onRetry={again} />
  const rows = todayRow(d).filter(x => x.side === 'texts')
  const u = usageRow(d).find(x => x.k === 'texts')
  return (
    <>
      {!d.texting_live && <p className="rx-note or-soon" role="status">{TEXTS_SOON}. Your campaigns are ready and start texting the day it turns on.</p>}
      <section className="or-today" aria-label="Texts today">
        <header className="dl-sec-h"><b>Today</b><small>{d.texting_live ? `${u.line} this week` : 'Texts sent and the replies to them'}</small></header>
        <div className="or-tiles is-texts">
          {rows.length > 0 && <Tiles rows={rows} label="Texts today" />}
          <button type="button" className="fx-tile or-need is-texts" onClick={onHot} data-need="replies">
            <span className="or-need-ic" aria-hidden="true"><Flame size={18} /></span>
            <span className="or-need-t"><b className="tp-num">{now.replies.toLocaleString('en-US')}</b><small>{now.replies === 1 ? 'reply' : 'replies'} waiting for you</small></span>
            <span className="or-need-go">Hot leads<ChevronRight size={15} aria-hidden="true" /></span>
          </button>
        </div>
      </section>
    </>
  )
}

function Campaigns({ show, phone, onImport, onAll }) {
  const word = show === 'calls' ? 'Calls' : 'Texts'
  return (
    <section className="or-camps" aria-label="Campaigns">
      <header className="dl-sec-h"><b>Campaigns</b><small>{HINT[show]}</small></header>
      <ReactivationCards hot={false} dialerLink={false} only={l => inFilter(l, show)}
        empty={<CenterEmpty phone={phone} icon={MessagesSquare} title="No campaigns yet" sub="Import a list of your own leads. Pick Calls, Texts or Both, and anyone who wants to talk shows in Hot leads & live transfers."
          action={onImport && <button type="button" className={phone ? 'ma-chip is-solid ma-press h81-ma-go' : 'tp-primary fx-accent'} onClick={onImport}>{phone ? <Upload size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}Import leads</button>} />}
        none={<p className="or-none" role="status">None of your campaigns are set to {word} or Both. <button type="button" className="tp-link" onClick={onAll}>Show all campaigns</button> and switch one.</p>} />
    </section>
  )
}
