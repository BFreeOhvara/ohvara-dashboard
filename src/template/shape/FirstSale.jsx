import { useMemo, useState } from 'react'
import { BadgeDollarSign, Check, CircleHelp, FileSignature, GraduationCap, MessageSquare, PhoneCall, UserRound } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Drawer, useAccount } from '../kit'
import { usePhone } from '../m/phone'
import { MyLeft } from '../Packet1301'
import { CarriersBox, Now } from '../RecruitParts1246'
import { Ctx, showCarriers } from '../recruitCtx1246.js'
import { WAY46, sampleChange } from '../recruitSample1246.js'
import { useWayPage } from '../useWayPage1300.js'
import { WaySheets } from '../WayCard1300'
import { TRAININGS } from './agency.js'
import { soonOf } from './today'
import { Av } from './bits'
import { Btn, Card, Stat } from './ui'
import { useCarriers } from './useAgency'
import { useDeals } from '../useDeals1282'
import { CARRIERS, TRAINING } from './where'

// P1298 — somebody on our team who hasn't sold yet: the way from their license to the first sale. The same steps as the recruit's own page and the
// Tracker (lib/path1234.js), so nobody keeps two lists. P1302: that way is the one list; next to it the next step as the blue box, the Team Leader and trainings. It goes by itself with the first deal.
// P1300: the same five steps, the same next thing to do and the same carriers as today's Overview (lib/way1300.js, WayCard1300.jsx), in this look.
// P1301: what Eterna wants fixed is on top of what's next (Now has it), and the next door with what's left for it is its own card on the right.
// ?way=start, form, agree, fix, sign, leader, train, orient, ready, call or sale shows another day of it.
const ICON = { start: UserRound, join: FileSignature, train: GraduationCap, call: PhoneCall, sale: BadgeDollarSign }
const newcomer = (name, key) => { const f = WAY46[key] || WAY46.sign, [first, ...rest] = name.split(' '); return { ...f, name, leader: 'Marcus Taylor', turn_who: 'Marcus', info: { ...f.info, first, last: rest.join(' ') } } }

export default function FirstSale() {
  const me = useAccount(), { search } = useLocation(), [p, setP] = useState(() => newcomer(me.name, new URLSearchParams(search).get('way'))), phone = usePhone(), deals = useDeals(), carriers = useCarriers(), trainings = TRAININGS.slice(0, 2), [carry, setCarry] = useState(false)
  const w = useMemo(() => ({ data: { on: true, me: p, rules: {} }, run: async fn => { await fn({ save: async x => setP(q => sampleChange(q, x)), home: async () => null, openFile: async () => '', addFile: async (kind, f) => setP(q => ({ ...q, files: [{ id: `${kind}${q.files.length}`, kind, name: f.name, at: new Date().toISOString() }, ...q.files] })) }) } }), [p])
  const x = useWayPage(w, false), { c, setOpen, setHelping } = x, { way } = c, last = { call: { go: 'Start calling', to: '/outreach?show=calls' }, sale: { go: 'Submit a deal', onClick: () => deals.store.open() } }[way.t.kind], cars = showCarriers(c)
  return <Ctx.Provider value={c}>
    <div className="nw-grid is-first" data-way={way.t.kind} data-pieces="">
      <Card title="Your way to the first sale" aside={<span className="nw-mini">{way.n} of {way.of} done</span>} className="nw-way">
        <i className="nw-track" role="progressbar" aria-label={`${way.n} of ${way.of} done`} aria-valuenow={way.n} aria-valuemin={0} aria-valuemax={way.of}><b data-wide="" style={{ width: `${(way.n / way.of) * 100}%` }} /></i>
        <ol className="nw-rows">{way.steps.map(s => { const I = ICON[s.key]; return (
          <li key={s.key} className={`nw-row is-${s.state}`} data-stage={s.key}><button type="button" className="nw-cover tp-bare" aria-label={`Open ${s.label}`} onClick={() => setOpen({ step: s.key })} />
            <span className="tp-av" aria-hidden="true">{s.state === 'done' ? <Check size={19} /> : <I size={19} />}</span><span className="nw-row-t"><b>{s.label}</b><small>{s.line}</small></span>{s.state === 'now' && !last && <span className="nw-row-e"><Btn onClick={() => setOpen({ step: s.key })}>Open it</Btn></span>}</li>) })}</ol>
        {!last && <div className="r46 nw-left"><MyLeft /></div>}
        <div className="nw-foot nw-foot-b"><Btn icon={FileSignature} {...(cars ? { onClick: () => setCarry(true) } : { to: CARRIERS })} data-way-carriers>Your carriers</Btn>{!p.turns?.stuck && <Btn icon={CircleHelp} onClick={() => setHelping(true)} data-way-stuck>I’m stuck</Btn>}</div>
      </Card>
      <div className="nw-stack" data-pieces="">
        {last ? <Stat one className="is-words" title="What’s next" fig={way.words.title} small={way.words.line} {...last} data-next-step={way.t.kind} /> : <div className="r46"><Now /></div>}
        <Card title="Your Team Leader"><ul className="nw-rows"><li className="nw-row"><Av name={p.leader} color="blue" /><span className="nw-row-t"><b>{p.leader}</b><small>Ask anything. No question is too small</small></span><span className="nw-row-e"><Btn icon={MessageSquare} to="/messages">Message</Btn></span></li></ul></Card>
        <Card title="Trainings this week"><ul className="nw-rows">{trainings.map(t => <li key={t.id} className="nw-row"><Link to={TRAINING} className="nw-cover" aria-label={`Open ${t.who}`} /><span className="tp-av" aria-hidden="true"><GraduationCap size={19} /></span><span className="nw-row-t"><b>{t.who}</b><small>{soonOf(wall(t))}, with {t.by}</small></span></li>)}</ul></Card>
      </div>
    </div>
    <Drawer open={cars && carry} onClose={() => setCarry(false)} title="Your carriers" sub={carriers.line}><div className="r46"><CarriersBox max={99} /></div></Drawer>
    <div className="r46"><WaySheets x={x} phone={phone} /></div>
  </Ctx.Provider>
}
const wall = t => new Date(t.iso).toLocaleString('sv-SE', { timeZone: t.tz }).replace(' ', 'T').slice(0, 16)
