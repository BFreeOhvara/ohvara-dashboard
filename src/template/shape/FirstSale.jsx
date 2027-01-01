import { useMemo, useState } from 'react'
import { BadgeDollarSign, Check, CircleHelp, FileSignature, GraduationCap, MessageSquare, PhoneCall, UserRound } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useAccount } from '../kit'
import { usePhone } from '../m/phone'
import { MyLeft } from '../Packet1301'
import { CarriersBox, Now } from '../RecruitParts1246'
import { Ctx, showCarriers } from '../recruitCtx1246.js'
import { WAY46, sampleChange } from '../recruitSample1246.js'
import { useWayPage } from '../useWayPage1300.js'
import { WaySheets } from '../WayCard1300'
import { TRAININGS } from './agency.js'
import { soonOf } from './today'
import { Btn, Card, Deep, Stat } from './ui'
import { useCarriers } from './useAgency'
import { useDeals } from '../useDeals1282'
import { CARRIERS, TRAINING } from './where'

// P1298 — somebody on our team who hasn't sold yet: the way from their license to the first sale. The same steps as the recruit's own page and the
// Tracker (lib/path1234.js), so nobody keeps two lists. The next step is the blue card. It goes by itself with the first deal.
// P1300: the same five steps, the same next thing to do and the same carriers as today's Overview (lib/way1300.js, WayCard1300.jsx), in this look.
// P1301: what Eterna wants fixed is on top of what's next (Now has it), and the next door with what's left for it is its own card on the right.
// ?way=start, form, agree, fix, sign, leader, train, orient, ready, call or sale shows another day of it.
const ICON = { start: UserRound, join: FileSignature, train: GraduationCap, call: PhoneCall, sale: BadgeDollarSign }
const newcomer = (name, key) => { const f = WAY46[key] || WAY46.sign, [first, ...rest] = name.split(' '); return { ...f, name, leader: 'Marcus Taylor', turn_who: 'Marcus', info: { ...f.info, first, last: rest.join(' ') } } }

export default function FirstSale() {
  const me = useAccount(), { search } = useLocation(), [p, setP] = useState(() => newcomer(me.name, new URLSearchParams(search).get('way'))), phone = usePhone(), deals = useDeals(), carriers = useCarriers(), trainings = TRAININGS.slice(0, 2)
  const w = useMemo(() => ({ data: { on: true, me: p, rules: {} }, run: async fn => { await fn({ save: async x => setP(q => sampleChange(q, x)), home: async () => null, openFile: async () => '', addFile: async (kind, f) => setP(q => ({ ...q, files: [{ id: `${kind}${q.files.length}`, kind, name: f.name, at: new Date().toISOString() }, ...q.files] })) }) } }), [p])
  const x = useWayPage(w, false), { c, setOpen, setHelping } = x, { way } = c, last = { call: { go: 'Start calling', to: '/outreach?show=calls' }, sale: { go: 'Submit a deal', onClick: () => deals.store.open() } }[way.t.kind], cars = showCarriers(c)
  return <Ctx.Provider value={c}>
    <div className="nw-grid is-first" data-way={way.t.kind}>
      <div className="nw-stack" data-pieces="">
        {last ? <Stat one className="is-words" title="What’s next" fig={way.words.title} small={way.words.line} {...last} data-next-step={way.t.kind} /> : <div className="r46"><Now /></div>}
        <Card title="Your way to the first sale" aside={<span className="nw-mini">{way.n} of {way.of} done</span>} className="nw-way">
          <i className="nw-track" role="progressbar" aria-label={`${way.n} of ${way.of} done`} aria-valuenow={way.n} aria-valuemin={0} aria-valuemax={way.of}><b data-wide="" style={{ width: `${(way.n / way.of) * 100}%` }} /></i>
          <ol className="nw-rows">{way.steps.map(s => { const I = ICON[s.key]; return (
            <li key={s.key} className={`nw-row is-${s.state}`} data-stage={s.key}><button type="button" className="nw-cover tp-bare" aria-label={`Open ${s.label}`} onClick={() => setOpen({ step: s.key })} />
              <span className="tp-av" aria-hidden="true">{s.state === 'done' ? <Check size={18} /> : <I size={18} />}</span><span className="nw-row-t"><b>{s.label}</b><small>{s.line}</small></span>{s.state === 'now' && !last && <span className="nw-row-e"><Btn onClick={() => setOpen({ step: s.key })}>Open it</Btn></span>}</li>) })}</ol>
          {!p.turns?.stuck && <div className="nw-foot"><Btn icon={CircleHelp} onClick={() => setHelping(true)} data-way-stuck>I’m stuck</Btn></div>}
        </Card>
      </div>
      <div className="nw-stack" data-pieces="">
        {!last && <div className="r46"><MyLeft /></div>}
        {cars && <Card title="Your carriers" className="nw-cars"><div className="r46"><CarriersBox max={phone ? 3 : 5} /></div></Card>}
        <Card title="Your Team Leader"><ul className="nw-rows"><li className="nw-row"><span className="tp-av" aria-hidden="true">MT</span><span className="nw-row-t"><b>{p.leader}</b><small>Ask anything. No question is too small</small></span><span className="nw-row-e"><Btn icon={MessageSquare} to="/messages">Message</Btn></span></li></ul></Card>
        <Card title="Trainings this week"><ul className="nw-rows">{trainings.map(t => <li key={t.id} className="nw-row"><Link to={TRAINING} className="nw-cover" aria-label={`Open ${t.who}`} /><span className="tp-av" aria-hidden="true"><GraduationCap size={18} /></span><span className="nw-row-t"><b>{t.who}</b><small>{soonOf(wall(t))}, with {t.by}</small></span></li>)}</ul></Card>
        {!cars && <Deep label="Your carriers" rows={[{ k: 'carriers', icon: FileSignature, label: 'Your carriers', line: carriers.line, to: CARRIERS }]} />}
      </div>
    </div>
    <div className="r46"><WaySheets x={x} phone={phone} /></div>
  </Ctx.Provider>
}
const wall = t => new Date(t.iso).toLocaleString('sv-SE', { timeZone: t.tz }).replace(' ', 'T').slice(0, 16)
