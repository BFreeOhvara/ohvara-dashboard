import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FileUp, Files, List, MessageSquareText, Phone, PhoneCall, TriangleAlert, Trophy } from 'lucide-react'
import { useDataSource, useDialerSide, useReactivation, useSampleSettings } from '../data'
import { Drawer, useNote } from '../kit'
import { DialerBody, DialerUsageBanner, ModeSwitch, Offer, TAKEN_OVER } from '../Dialer'
import { ZonePanel } from '../DialerZones'
import { useZones } from '../useZones'
import { ReactivateDrawer, ReactivationCards } from '../Reactivate'
import { leadTypeLabel, waitCardLine } from '../../lib/reactivation.js'
import { liveCampaigns } from '../leadsTabs1147'
import { useCallSheets } from '../useCallSheet1241'
import { usePhone } from '../m/phone'
import { isNativeApp } from '../../lib/native'
import { shown } from '../../lib/deedstoneCall'
import { DESKTOP_HINT, NO_PRESS, TEXTS_SOON, hours, startBlock, talkTime, usageOf } from '../../lib/dialer.js'
import { DEFAULT_TIMEZONE } from '../../lib/timezones.js'
import { callTaken, useCallAsked } from './callNow'
import { Tag } from './bits'
import { Btn, Card, Count, Page, Quick, Stat } from './ui'
import { useIntoView } from './useIntoView'
import { useToday } from './useToday'
import { CALLS_LOG, outreachPlace } from './where'

// P1298 — Outreach: calling and texting their own lists, beside each other in one card, neither one before the other. Left: who can be called now and
// Start dialing; while a call is on, that half is the call. Right: the replies that wait. Under it today in one line, then the lists, each with how
// many were called and texted and one switch. Calling hours, what we send and a whole list are one tap deeper. The Dialer itself is today's.
const num = n => Number(n || 0).toLocaleString('en-US'), people = n => (n === 1 ? 'person' : 'people')
export default function Outreach() {
  const go = useNavigate(), { search } = useLocation(), place = outreachPlace(search), phone = usePhone(), side = useDialerSide(), dial = side.useDialer({ fast: true }), { data: d } = dial, rx = useReactivation(), { lists: all = [] } = rx.useLists(), lists = liveCampaigns(all), today = useToday(), sheets = useCallSheets()
  const [adding, setAdding] = useState(place.add), [deep, setDeep] = useState(null), shut = () => { setDeep(null); if (place.list) go('/outreach', { replace: true }) }, on = !!d?.session, plan = !!d && !d.unavailable && !!d.subscription && d.subscription.status !== 'ended', one = place.list && lists.find(l => l.id === place.list)
  const texted = lists.some(l => ['texts', 'both'].includes(l.mode || 'texts')), setup = plan && !d.cell, open = on || setup, t = d?.today || {}
  return (
    <Page title="Outreach" sub="Calls and texts to the lists you bring in" className="nw-out"
      tools={<>{sheets.on && <Btn icon={Phone} onClick={() => sheets.store.open({ came: 'new' })} data-new-call>New call</Btn>}<Btn icon={List} to={CALLS_LOG}>Call log</Btn></>} main={<Btn blue icon={FileUp} onClick={() => setAdding(true)} data-import-btn>Import a list</Btn>}>
      {d && !d.unavailable && <DialerUsageBanner data={d} phone={false} />}
      {d && !d.unavailable && lists.length > 0 && <div className="nw-stats" role="group" aria-label="Today" data-pieces="">
        <Stat icon={PhoneCall} title="Calls today" small={`${num(t.connects)} picked up, ${talkTime(t.talk_secs)} talking`} fig={num(t.dials)} data-quick="dials" />
        <Stat icon={MessageSquareText} title="Texts sent today" small={`${num(t.replies)} wrote back`} fig={num(t.texts_sent)} data-quick="texts" />
        <Stat icon={Trophy} title="Sold today" small={t.sold ? 'From your own lists' : 'Nobody yet today'} fig={num(t.sold)} data-quick="sold" />
      </div>}
      <Card className="nw-outc" aria-label="Calls and texts">
      <section className={`nw-duo${open ? ' is-open' : ' nw-one'}`} aria-label="Calls and texts">
        <Calls d={d} dial={dial} side={side} plan={plan} setup={setup} phone={phone} focus={place.call} any={lists.length > 0} onHours={() => setDeep('hours')} onOffer={() => setDeep('offer')} />
        <Texts d={d} n={today.call.filter(r => r.kind === 'hot').length} on={texted} any={lists.length > 0} blue={open} onWhat={() => setDeep('what')} />
      </section>
      <div className="nw-lists">
      {lists.length > 0 ? <><h2>Your lists</h2><ul className="nw-rows">{lists.map(l => <OneList key={l.id} l={l} rx={rx} />)}</ul></>
        : <div className="nw-none"><b>No lists yet</b><p>Bring in people you already have, from a file or one by one. We text them, you call them, and anybody who wants to talk shows on Leads.</p><Btn icon={FileUp} onClick={() => setAdding(true)}>Import a list</Btn></div>}
      {lists.length > 1 && <button type="button" className="nw-more nw-alll" onClick={() => setDeep('lists')} data-all-lists><Files size={15} aria-hidden="true" />See all your lists, or merge two</button>}
      </div>
      </Card>

      <Drawer open={!!one} onClose={shut} title={one?.name || 'Your list'} sub="Everybody on it, and how we reach them"><div className="nw-onelist"><ReactivationCards hot={false} only={l => l.id === place.list} dialerLink={false} /></div></Drawer>
      <Drawer open={deep === 'lists'} onClose={shut} title="Your lists" sub="Who we call and text for you"><div className="nw-alllists"><ReactivationCards hot={false} dialerLink={false} empty={<p className="nw-quiet">No lists yet.</p>} /></div></Drawer>
      <Drawer open={deep === 'what'} onClose={shut} title="What we send" sub="The same for everybody on a list set to Texts or Both"><What d={d} /></Drawer>
      <Drawer open={deep === 'hours'} onClose={shut} title="When you can call" sub="Each state has its own hours. We only call inside them"><Hours d={d} side={side} /></Drawer>
      <Drawer open={deep === 'offer' && !plan} onClose={shut} title="Calling your lists" sub="We dial, you talk to who picks up">{d && <div className="nw-offer"><Offer d={d} rx={side} /></div>}</Drawer>
      <ReactivateDrawer open={adding} onClose={() => { setAdding(false); if (place.add) go('/outreach', { replace: true }) }} />
    </Page>
  )
}
const Track = ({ pct, label, level = '' }) => <i className={`nw-track is-${level}`} role="progressbar" aria-label={label} aria-valuenow={Math.round(Math.min(100, pct))} aria-valuemin={0} aria-valuemax={100}><b data-wide="" style={{ width: `${Math.min(100, pct)}%` }} /></i>
const Label = ({ icon: Icon, children }) => <h2 className="nw-duo-h"><Icon size={19} aria-hidden="true" />{children}</h2>

// The left half. Before a call: who's ready, one button, until when it's open and the hours used. It starts here, or says why it can't.
function Calls({ d, dial, side, plan, setup, phone, focus, any, onHours, onOffer }) {
  const source = useDataSource(), { data: settings } = useSampleSettings(), tz = settings?.timeZone || DEFAULT_TIMEZONE, z = useZones(side, tz, d?.ready), note = useNote(), asked = useCallAsked(), [missed, setMissed] = useState(false), rang = useRef(null), stopped = useRef(false), box = useIntoView(focus && phone)
  const s = d?.session || null, idle = plan && !setup && !s
  // Their phone rang and nobody pressed 1 (stopping it themself doesn't count).
  useEffect(() => {
    if (s?.id && s.status === 'ringing_agent' && s.via === 'desktop') { rang.current = s.id; return }
    if (!s?.id && rang.current && !stopped.current) setMissed(true)
    rang.current = null; if (!s?.id) stopped.current = false
  }, [s?.id, s?.status, s?.via])
  const via = isNativeApp() || phone ? 'app' : 'desktop', block = d ? startBlock(d, { source }) : null, ready = d?.ready || 0
  const start = async () => {
    setMissed(false); stopped.current = false
    try { const r = await side.start(via); if (via === 'app' && r?.dial && source === 'real') window.location.href = `tel:${r.dial}`; note(via === 'app' ? 'Your phone is dialing in' : 'Calling your cell. Answer and press 1') } catch (e) { note.bad(e.message) }
  }
  useEffect(() => { if (!asked || !d) return; callTaken(); if (idle && !block && ready) setTimeout(start, 0) }, [asked, !!d]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <div className="nw-half" />
  const u = usageOf(d.usage), until = Math.max(0, ...z.rows.filter(r => r.status === 'open').map(r => r.to)), bad = [missed && via === 'desktop' && NO_PRESS, d.taken_over && TAKEN_OVER, block].filter(Boolean), at = ms => new Date(ms).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(':00', '')
  return (
    <div className={`nw-half is-calls${s ? ' is-on' : ''}`} ref={box} data-calling={s ? 'on' : idle ? 'idle' : 'setup'} onClickCapture={e => { if (e.target.closest('[data-ctl="stop"]')) stopped.current = true }}>
      <Label icon={PhoneCall}>Calls</Label>
      {d.unavailable && <p className="nw-duo-p">Calling your lists opens soon.</p>}
      {!plan && !d.unavailable && <><p className="nw-duo-p">We dial your list for you and put you through to whoever picks up.</p><div className="nw-duo-a"><Btn className="is-big" onClick={onOffer} data-offer>See what it costs</Btn></div></>}
      {idle && !any && <p className="nw-duo-p" data-phase="empty">We dial your list for you and put you through to whoever picks up. Import a list and everybody on it is ready to call.</p>}
      {idle && any && <div data-phase="ready">
        <p className="nw-huge"><Count k="ready" value={ready} /></p>
        <p className="nw-duo-p">{ready ? `${people(ready)} you can call now` : z.nextPerson ? `Nobody right now. ${z.nextPerson.when}: ${z.nextPerson.why}` : any ? `Nobody you can call right now.${z.nextOpen ? ` ${z.nextOpen}.` : ''}` : 'Import a list and everybody on it is ready to call.'}</p>
        {bad.map(t => <p key={t} className="nw-duo-bad" role="alert"><TriangleAlert size={16} aria-hidden="true" />{t}</p>)}
        <div className="nw-duo-a"><Btn className="is-big" icon={Phone} disabled={!!block || !ready} onClick={start} data-start>Start dialing</Btn><button type="button" className="nw-ln" aria-haspopup="dialog" onClick={onHours} data-hours>{until ? `Open until ${at(until)}` : 'Closed right now'}</button></div>
        <p className="nw-duo-u" title={u.line}>{hours(d.usage?.minutes || 0)} of {hours(d.usage?.included || 0)} hours used this week</p><Track pct={u.pct} label="Calling hours used this week" level={u.level} />
      </div>}
      <div className={`nw-dialer${idle || !plan ? ' is-hid' : ''}`}><DialerBody phone={phone} dial={dial} embedded /></div>
    </div>
  )
}

// The right half: the replies that wait, and what we send.
function Texts({ d, n, on, any, blue, onWhat }) {
  const t = d?.texts || {}, soon = d && !d.texting_live
  return (
    <div className={`nw-half is-texts${blue ? ' nw-one' : ''}`} data-texts={soon ? 'soon' : on ? 'on' : 'off'}>
      <Label icon={MessageSquareText}>Texts</Label>
      {on ? <>
        <p className="nw-huge"><Count k="replies" value={n} /></p>
        <p className="nw-duo-p">{n === 1 ? 'reply waiting for you' : 'replies waiting for you'}</p>
        <div className="nw-duo-a"><Btn className="is-big" icon={MessageSquareText} to="/leads?tab=hot" data-read>Read them</Btn><button type="button" className="nw-ln" aria-haspopup="dialog" onClick={onWhat} data-what>What we send</button></div>
        {soon ? <p className="nw-duo-u">{TEXTS_SOON}. Your lists start the day it does.</p> : t.included > 0 && <><p className="nw-duo-u">{num(t.sent)} of {num(t.included)} texts sent this week</p><Track pct={t.pct ?? (t.sent / t.included) * 100} label="Texts sent this week" /></>}
      </> : <><p className="nw-duo-p">{any ? 'We text a list for you over three weeks and show you who writes back. Set a list to Texts or Both to start.' : 'We text your list for you over three weeks and show you who writes back.'}</p><div className="nw-duo-a"><button type="button" className="nw-ln" aria-haspopup="dialog" onClick={onWhat} data-what>What we send</button></div></>}
    </div>
  )
}

// One list: how many were called and texted, how many booked, and one switch for how we reach them. Its name opens everything about it.
const WORD = { draft: ['yellow', 'Not started'], paused: ['yellow', 'Paused'], done: ['gray', 'Done'], waiting_scrub: ['gray', 'Checking'] }
function OneList({ l, rx }) {
  const p = l.progress || {}, total = p.total || l.callable || 0, mode = l.mode || 'texts', live = (rx.useLeadTypes ? rx.useLeadTypes() : []).find(t => t.key === (l.lead_type || 'mortgage_protection'))?.live ?? true, waits = !live && ['working', 'waiting_scrub'].includes(l.status) && mode !== 'dialer', chip = WORD[l.status]
  const way = (Icon, word, v, on) => <div className={`nw-way-l${on ? '' : ' is-off'}`}><Icon size={17} aria-hidden="true" /><span>{word}<b>{on ? `${num(v)} of ${num(total)}` : 'Off'}</b></span><Track pct={on && total ? (v / total) * 100 : 0} label={`${word}: ${num(v)} of ${num(total)}`} /></div>
  return (
    <li className="nw-row nw-alist" data-list={l.id}>
      <Link to={`/outreach?list=${l.id}`} className="nw-cover" aria-label={`Open ${l.name}`} />
      <div className="nw-row-t"><h3>{l.name}{chip && <Tag color={chip[0]}>{chip[1]}</Tag>}</h3><p>{[leadTypeLabel(l.lead_type, true), `${num(total)} ${people(total)}`, p.booked > 0 && `${p.booked} booked`].filter(Boolean).join(', ')}</p>{waits && <p role="status">{waitCardLine(l.lead_type)}</p>}</div>
      {way(Phone, 'Called', l.dialer?.dialed, mode !== 'texts')}{way(MessageSquareText, 'Texted', p.texted ?? p.worked, mode !== 'dialer')}
      <div className="nw-row-e">{['working', 'draft', 'paused'].includes(l.status) && <ModeSwitch list={l} rx={rx} />}{l.status === 'draft' && <Btn to={`/outreach?list=${l.id}`}>Start it</Btn>}</div>
    </li>
  )
}

function Hours({ d, side }) {
  const { data: settings } = useSampleSettings(), tz = settings?.timeZone || DEFAULT_TIMEZONE, z = useZones(side, tz, d?.ready), m = d?.month || {}
  return (
    <div className="nw-stack">
      <ZonePanel z={z} tz={tz} compact />
      <section><h3 className="nw-kick">How often we try somebody</h3><p className="nw-hint">Up to {d?.settings?.max_tries ?? 3} tries each, on different days. Machines and no answers are skipped, and we stop when they say no.</p></section>
      {d?.cell && <section><h3 className="nw-kick">How a call starts</h3><p className="nw-hint">{isNativeApp() ? 'Your phone dials in and we connect you.' : DESKTOP_HINT(shown(d.cell)).replace(/^\w/, c => c.toUpperCase())}</p></section>}
      <section><h3 className="nw-kick">Last 30 days</h3><Quick label="Last 30 days" rows={[[num(m.dials), 'calls'], [num(m.connects), 'picked up'], [talkTime(m.talk_secs), 'talking'], [num(m.sold), 'sold']]} /></section>
    </div>
  )
}
function What({ d }) {
  return (
    <div className="nw-stack">
      <section><h3 className="nw-kick">When</h3><p className="nw-hint">Up to 6 texts in three weeks: the first day, the day after, then on day 3, 7, 14 and 21. Always between 8 AM and 8 PM where they live.</p></section>
      <section><h3 className="nw-kick">When we stop</h3><p className="nw-hint">As soon as they write back. If they want to talk, they’re on Leads under Hot and you get a notification. If they write STOP, nobody texts them again.</p></section>
      <section><h3 className="nw-kick">The first one</h3><p className="nw-said">Hi Denise, this is Kinward Protection for Dana. You asked about mortgage protection. Still looking?</p></section>
      {d && !d.texting_live && <p className="nw-hint">{TEXTS_SOON}.</p>}
    </div>
  )
}
