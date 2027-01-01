import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight, MailCheck, UserCheck } from 'lucide-react'
import { useNote } from './kit'
import { paths } from './paths'
import { useNavKeys } from './useProducts'
import { useDeals } from './useDeals1282'
import { STEP_MOVED } from '../lib/team1120.js'
import { useWayPage } from './useWayPage1300.js'
import { Ctx, groupDone, groupWord, groupsOf, nextGroup, showCarriers, useRecruit } from './recruitCtx1246.js'
import { CarriersBox, Group, HelpSheet, Now, One, Sheet, Step } from './RecruitParts1246'
import { MyLeft } from './Packet1301'

// P1300 (Brayden, Dec 31: "Take someone, freshly licensed, and get the ball moving for them. Their contracts should be over here.") — what's next in one
// card, the five steps to the first sale, and their carriers. It's the recruit portal's own pieces and the same steps (path1234.js), small: what a tap
// opens there as a page opens here in a sheet. It's gone by itself after the first sale.
export default function WayCard({ w, phone }) {
  return w.data.confirm ? <Confirm w={w} phone={phone} /> : <Way w={w} phone={phone} />
}
const box = phone => (phone ? 'ma-glass ma-rise is-phone' : 'fx-tile')

function Way({ w, phone }) {
  const deals = useDeals().deals?.length || 0, before = useRef(deals) // their first sale: the card says goodbye right then, not at the next visit. (.deals = the server has it; .all counts one that's still on its way)
  useEffect(() => { if (deals > before.current) window.dispatchEvent(new CustomEvent(STEP_MOVED, { detail: 'deal' })); before.current = deals }, [deals])
  const x = useWayPage(w), { c, setOpen, setHelping } = x, { me, way } = c, cars = showCarriers(c)
  return <Ctx.Provider value={c}>
    <div className={`w13${phone ? ' is-phone' : ''}${cars ? ' has-cars' : ''}`} data-way={way.t.kind}>
      <section className={`${box(phone)} w13-main`} aria-label="Your way to the first sale">
        <Now last={['call', 'sale'].includes(way.t.kind) ? <One title={way.words.title} line={way.words.line} kind={way.t.kind}><Last kind={way.t.kind} /></One> : null} />
        <div className="w13-way"><header><b>Your way to the first sale</b>{!me.turns?.stuck && <button type="button" className="r46-text" onClick={() => setHelping(true)} data-way-stuck>I’m stuck</button>}</header>
          <ol className="w13-line">{way.steps.map((s, n) => <li key={s.key} className={`is-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}><button type="button" onClick={() => setOpen({ step: s.key })} aria-label={`${s.label}: ${s.line}`} data-way-step={s.key} data-state={s.state}>
            <i aria-hidden="true">{s.state === 'done' ? <Check size={16} /> : n + 1}</i><span><b>{s.label}</b><small>{s.line}</small></span></button></li>)}</ol></div>
        <MyLeft />
      </section>
      {cars && <section className={`${box(phone)} w13-cars`} aria-label="Your carriers"><h2>Your carriers</h2><CarriersBox max={phone ? 3 : 4} /></section>}
    </div>
    <WaySheets x={x} phone={phone} />
  </Ctx.Provider>
}
// What a tap opens: one of the five steps with everything in it, a part of their info, or help.
export function WaySheets({ x, phone }) {
  const { open, setOpen, helping, setHelping } = x, { me, way } = useRecruit(), close = () => setOpen(null), s = way.steps.find(i => i.key === open?.step), g = groupsOf(me).find(i => i.key === open?.info)
  return <>
    <Sheet open={!!s} onClose={close} title={s?.label} sub={s?.line}><div className={`r46-sheet w13-sheet${phone ? ' is-phone' : ''}`}>{s && (s.items.length > 0 ? <ul className="r46-steps">{s.items.map(i => <Step key={i.key} i={i} />)}</ul> : <div className="r46-acts"><Last kind={s.key} /></div>)}
      {s?.key === 'start' && <Rows me={me} onPick={k => setOpen({ info: k })} />}</div></Sheet>
    <Sheet open={!!g} onClose={close} title={g?.label}><div className={`r46-sheet w13-sheet${phone ? ' is-phone' : ''}`}>{g && <Group key={g.key} g={g} next={nextGroup(g, me)} onNext={() => setOpen({ info: nextGroup(g, me).key })} onDone={close} />}</div></Sheet>
    <HelpSheet open={helping} onClose={() => setHelping(false)} />
  </>
}
// The first call and the first sale: where to go.
export function Last({ kind }) {
  const keys = useNavKeys(), deals = useDeals()
  if (kind === 'sale') return deals.on ? <button type="button" className="tp-primary fx-accent" onClick={() => deals.store.open()} data-way-go="sale">Submit a deal</button> : <Link className="tp-primary fx-accent" to={paths.submit()} data-way-go="sale">Submit a deal</Link>
  return keys.has('leads') ? <Link className="tp-primary fx-accent" to={paths.leads()} data-way-go="call">Open Leads</Link> : null
}
// What they told us, to look at or change.
const Rows = ({ me, onPick }) => <div className="w13-rows"><b>What you told us</b>{groupsOf(me).filter(g => g.key !== 'work').map(g => <button key={g.key} type="button" onClick={() => onPick(g.key)} data-row={g.key}><i className={groupDone(g, me) ? 'is-done' : ''} aria-hidden="true">{groupDone(g, me) && <Check size={14} />}</i><span><b>{g.label}</b><small>{groupWord(g, me)}</small></span><ChevronRight size={18} aria-hidden="true" /></button>)}</div>

// Their line on the team's list may hold what somebody else typed, so first it has to be them: their email, or their leader's word.
function Confirm({ w, phone }) {
  const note = useNote(), [sent, setSent] = useState(false), { confirm, email, who } = w.data, mail = confirm === 'mail'
  const again = async () => { try { await w.run(async api => { await api.resend(); return null }); setSent(true) } catch (e) { note.bad(e.message) } }
  return <div className={`w13${phone ? ' is-phone' : ''}`} data-way="confirm"><section className={`${box(phone)} w13-main is-wait`} aria-label="Your way to the first sale"><span className="ow-ic" aria-hidden="true">{mail ? <MailCheck size={18} /> : <UserCheck size={18} />}</span>
    <div className="w13-one"><small>What’s next</small><h2>{mail ? 'Confirm your email' : `${who || 'Your leader'} is checking that it’s you`}</h2>
      <p>{mail ? <>We sent a link to <b>{email}</b>. Tap it, and your steps to the first sale show here.</> : `You’re on your team’s list already, with another email. Once ${who || 'your leader'} says it’s you, your steps to the first sale show here.`}</p>
      {mail && <div className="w13-do"><button type="button" className="r46-soft" disabled={sent} onClick={again} data-way-resend>{sent ? 'Sent. Look in spam too.' : 'Send it again'}</button></div>}</div></section></div>
}
