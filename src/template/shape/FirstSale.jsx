import { useMemo, useState } from 'react'
import { BadgeDollarSign, Check, FileSignature, GraduationCap, IdCard, Handshake, MessageSquare, PhoneCall, School, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Drawer, useAccount } from '../kit'
import { useDeals } from '../useDeals1282'
import { pathView } from '../../lib/path1234.js'
import { RECRUITS46, sampleChange } from '../recruitSample1246.js'
import { TRAININGS } from './agency.js'
import { soonOf } from './today'
import { Btn, Card, Deep, Stat } from './ui'
import { useCarriers } from './useAgency'
import { CARRIERS, TRAINING } from './where'

// P1298 — somebody on our team who hasn't sold yet: the way from their license to the first sale. The same steps as the recruit's own page and the
// Tracker (lib/path1234.js), so nobody keeps two lists. The next step is the blue card. It goes by itself with the first deal.
const ICON = { start: UserRound, course: School, test: GraduationCap, license: IdCard, join: Handshake, train: GraduationCap, calls: PhoneCall }
const LEFT = ['contracts', 'expectations', 'carrier_proof', 'academy_exam', 'roleplay', 'crm']   // the sample's new agent has their license and is on their contracts
const newcomer = name => { const f = RECRUITS46.form, [first, ...rest] = name.split(' '); return { covered: [], ...f, name, leader: 'Marcus Taylor', info: { ...f.info, first, last: rest.join(' ') }, done: Object.fromEntries(Object.entries(f.done).filter(([k]) => !LEFT.includes(k))) } }

export default function FirstSale() {
  const me = useAccount(), deals = useDeals(), carriers = useCarriers(), [p, setP] = useState(() => newcomer(me.name)), [open, setOpen] = useState(null), v = useMemo(() => pathView(p, {}), [p])
  const { next } = v, done = v.stages.filter(s => s.state === 'done').length, all = v.stages.length + 1, stage = v.stages.find(s => s.key === open), trainings = TRAININGS.slice(0, 2)
  const mark = key => setP(x => sampleChange(x, { done: key })), theirs = next?.who === 'leader', small = s => (s.state === 'done' ? 'Done' : s.state === 'now' ? `${s.done} of ${s.of} done. Next: ${(s.items.find(i => i.state === 'now')?.label || '').replace(/^\w/, c => c.toLowerCase())}` : { train: 'Opens when your contracts are in', calls: 'Opens when training is done' }[s.key] || 'Later')
  return <>
    <div className="nw-grid is-first">
      <Card title="Your way to the first sale" aside={<span className="nw-mini">{done} of {all} done</span>} className="nw-way">
        <i className="nw-track" role="progressbar" aria-label={`${done} of ${all} done`} aria-valuenow={done} aria-valuemin={0} aria-valuemax={all}><b data-wide="" style={{ width: `${(done / all) * 100}%` }} /></i>
        <ol className="nw-rows">
          {v.stages.map(s => { const I = ICON[s.key] || UserRound; return (
            <li key={s.key} className={`nw-row is-${s.state}`} data-stage={s.key}><button type="button" className="nw-cover tp-bare" aria-label={`Open ${s.label}`} onClick={() => setOpen(s.key)} />
              <span className="tp-av" aria-hidden="true">{s.state === 'done' ? <Check size={18} /> : <I size={18} />}</span><span className="nw-row-t"><b>{s.label}</b><small>{small(s)}</small></span>{s.state === 'now' && <span className="nw-row-e"><Btn blue onClick={() => setOpen(s.key)}>Open it</Btn></span>}</li>
          ) })}
          <li className="nw-row is-later"><span className="tp-av" aria-hidden="true"><BadgeDollarSign size={18} /></span><span className="nw-row-t"><b>First sale</b><small>Submit it here and it’s posted for your team</small></span>{deals.on && <span className="nw-row-e"><button type="button" className="nw-more" onClick={() => deals.store.open()}>Submit a deal</button></span>}</li>
        </ol>
      </Card>
      <div className="nw-stack" data-pieces="">
        {next ? <Stat one className="is-words" title={theirs ? 'Waiting on your Team Leader' : 'Next up'} fig={next.label} small={next.does} go={theirs ? `Message ${p.leader.split(' ')[0]}` : 'Open it'} {...(theirs ? { to: '/messages' } : { onClick: () => setOpen(next.stage) })} data-next-step={next.key} />
          : <Stat one className="is-words" title="Next up" fig="Your first call" small="Everything’s done. Call the first person on your list." go="Start calling" to="/outreach?show=calls" />}
        <Card title="Your Team Leader"><ul className="nw-rows"><li className="nw-row"><span className="tp-av" aria-hidden="true">MT</span><span className="nw-row-t"><b>{p.leader}</b><small>Ask anything. No question is too small</small></span><span className="nw-row-e"><Btn icon={MessageSquare} to="/messages">Message</Btn></span></li></ul></Card>
        <Card title="Trainings this week"><ul className="nw-rows">{trainings.map(t => <li key={t.id} className="nw-row"><Link to={TRAINING} className="nw-cover" aria-label={`Open ${t.who}`} /><span className="tp-av" aria-hidden="true"><GraduationCap size={18} /></span><span className="nw-row-t"><b>{t.who}</b><small>{soonOf(wall(t))}, with {t.by}</small></span></li>)}</ul></Card>
        <Deep label="Your carriers" rows={[{ k: 'carriers', icon: FileSignature, label: 'Your carriers', line: carriers.line, to: CARRIERS }]} />
      </div>
    </div>
    <Drawer open={!!stage} onClose={() => setOpen(null)} title={stage?.label} sub={stage && (stage.state === 'later' ? 'Have a look. It opens when you get here.' : `${stage.done} of ${stage.of} done`)}>
      <ol className="nw-rows nw-waylist">{stage?.items.map(i => <li key={i.key} className={`nw-row is-${i.state}`} data-way={i.key}><span className="tp-av" aria-hidden="true">{i.state === 'done' ? <Check size={18} /> : <Dotted />}</span><span className="nw-row-t"><b>{i.label}</b>{i.does && i.state !== 'done' && <small>{i.does}</small>}</span>{i.state === 'now' && i.who !== 'leader' && <span className="nw-row-e"><Btn blue onClick={() => mark(i.key)}>{i.button || 'Done'}</Btn></span>}</li>)}</ol>
    </Drawer>
  </>
}
const Dotted = () => <i className="nw-ring0" />
const wall = t => new Date(t.iso).toLocaleString('sv-SE', { timeZone: t.tz }).replace(' ', 'T').slice(0, 16)
