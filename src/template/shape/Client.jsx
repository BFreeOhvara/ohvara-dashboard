import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CalendarPlus, Check, Copy, Ear, Ellipsis, Pencil, Phone, PhoneOff, Send, ShieldOff, UserCheck } from 'lucide-react'
import { useSampleActions, useSampleActivity, useSampleLeads } from '../data'
import { Drawer, useNote } from '../kit'
import { SaleDrawer } from '../Sale1169'
import { StageBlock } from '../Stages911'
import { BookCall } from '../TemplateFrame'
import { useTeamMessage, useLapse } from '../clientSaves'
import { useSampleThreads } from '../data'
import { useDeals } from '../useDeals1282'
import { leadOfClient } from '../m/appModel'
import { targetOf } from '../../lib/deedstoneCall'
import { formatPhone, telOf } from '../phoneMask'
import { addDays } from '../../lib/clientCheck.js'
import { day, dollars, last12, short, storyOf } from './book.js'
import { Months, Tag } from './bits'
import { CallBtn } from './people'
import { said, say, unsay } from './said'
import { SERVICING } from './switches'
import { beside } from './beside'
import { Btn, Card, Menu, Page } from './ui'
import { useBook } from './useBook'

// P1293 — one page per client. Five questions, always in the same place: is it in force, what does the carrier still need, when's the next
// payment, what does it pay me, is there an old policy to cancel. What they can do about an answer sits right next to it. Beside it who
// they are, and what happened so far.
export default function Client() {
  const { id } = useParams(), book = useBook(), r = book.rows.find(x => x.id === id)
  const { data: leads } = useSampleLeads(), { data: act } = useSampleActivity(), { store } = useDeals()
  const [menu, setMenu] = useState(null), [app, setApp] = useState(false), [sale, setSale] = useState(false), [ends, setEnds] = useState(false), [booking, setBook] = useState(false), note = useNote()
  if (!r) return <Page title="Client" back={{ to: '/clients', label: 'Clients' }}><Card><div className="nw-none"><b>This client isn’t here any more</b><p>It may have been taken back or removed.</p></div></Card></Page>
  const from = r.client ? leadOfClient(r.client, leads) : leads.find(l => l.id === r.deal?.lead_id) || null
  const copy = async (text, words) => { try { await navigator.clipboard.writeText(text); note(words) } catch { note.bad('Couldn’t copy it') } }
  const rows = [
    r.deal && { key: 'deal', icon: Pencil, label: 'Change it or take it back', onClick: () => store.open({ deal: r.deal }) },
    r.client && !r.ended && { key: 'book', icon: CalendarPlus, label: 'Book a call', sub: 'It goes on your calendar', onClick: () => setBook(true) },
    r.client && !r.ended && { key: 'app', icon: Send, label: 'Send app link', sub: `${r.who}’s own page with the policy`, onClick: () => setApp(true) },
    !r.ended && !r.waiting && !r.coming && { key: 'ended', icon: ShieldOff, label: 'It ended', sub: 'Cancelled or lapsed for good', onClick: () => setEnds(true) },
  ].filter(Boolean)
  return (
    <Page title={r.name} back={{ to: '/clients', label: 'Clients' }} className="nw-client"
      tools={<><Tag color={r.color}>{r.label}</Tag>{rows.length > 0 && <Btn className="is-icon" aria-label={`More for ${r.who}`} aria-haspopup="menu" aria-expanded={!!menu} onClick={e => setMenu({ at: beside(e, 'below') })} data-client-more><Ellipsis size={18} aria-hidden="true" /></Btn>}</>}
      main={r.phone ? <CallBtn blue={!r.ended} name={r.name} target={targetOf('client', r.client || { id: r.id, client_first_name: r.who, client_last_name: '', client_phone: r.phone })} label={`Call ${r.who}`} /> : r.deal && <Btn blue icon={Phone} onClick={() => store.open({ deal: r.deal, box: 'phone' })} data-add-phone>Add a phone</Btn> }>
      <div className="nw-two">
        <div className="nw-stack">
          <Card className="nw-five" aria-label="This policy" data-five>
            {r.heads && <p className="nw-heads"><Ear size={16} aria-hidden="true" />{r.heads}</p>}
            <dl><InForce r={r} today={book.today} /><Needs r={r} /><NextPay r={r} /><Pays r={r} today={book.today} onAdd={() => (r.deal ? store.open({ deal: r.deal, box: 'product' }) : setSale(true))} /><OldOne r={r} /></dl>
          </Card>
          {SERVICING && r.client && <Team c={r.client} r={r} />}
        </div>
        <aside className="nw-side is-flat" aria-label={`About ${r.who}`}>
          <Card title="Details">
            <dl className="nw-facts">
              {r.phone && <div><dt>Phone</dt><dd><span className="tp-num">{formatPhone(r.phone)}</span><button type="button" className="nw-copy" aria-label={`Copy ${formatPhone(r.phone)}`} onClick={() => copy(formatPhone(r.phone), `${formatPhone(r.phone)} copied`)}><Copy size={15} aria-hidden="true" /></button></dd></div>}
              {r.place && <div><dt>Lives in</dt><dd>{r.place}</dd></div>}
              <div><dt>Policy</dt><dd>{[r.carrier, r.product].filter(Boolean).join(', ')}</dd></div>
              <div><dt>Policy number</dt><dd>{r.number || (r.waiting ? 'After it’s approved' : 'Not added')}</dd></div>
              <div><dt>Annual premium</dt><dd><b className="tp-money">{dollars(r.ap)}</b><button type="button" className="nw-link" onClick={() => (r.deal ? store.open({ deal: r.deal }) : setSale(true))} data-sale-edit>Change</button></dd></div>
              {r.client?.notes && <div><dt>Notes</dt><dd>{r.client.notes}</dd></div>}
              {from && <div><dt>Came from</dt><dd><Link to={`/leads/${from.id}`} className="nw-link">Your lead, {from.first_name}</Link></dd></div>}
            </dl>
          </Card>
          <Story r={r} today={book.today} act={act} />
        </aside>
      </div>
      <Menu open={!!menu} at={menu?.at} onClose={() => setMenu(null)} label={`More for ${r.who}`} rows={rows} />
      <SaleDrawer open={sale} client={r.client ? { id: r.id, name: r.name, sale: { ap: r.ap, carrier: r.carrier, product: r.product } } : null} onClose={() => setSale(false)} />
      {r.client && <AppLink c={r.client} who={r.who} open={app} onClose={() => setApp(false)} copy={copy} />}
      {r.client && <BookCall open={booking} to={r.client.id} onClose={() => setBook(false)} />}
      <Drawer open={ends} center onClose={() => setEnds(false)} title="Did this policy end?" sub={r.name} footer={<Btn blue onClick={() => { say(r.id, { ended: 'You said it ended today' }); setEnds(false); note(`${r.name} is closed`) }} data-ends>Yes, it ended</Btn>}>
        <p className="tp-mid">It moves to Closed. If it ended before it was a year old, part of what it paid you goes back to {r.carrier}.</p>
      </Drawer>
    </Page>
  )
}

// One question: what it's called, the answer, one line that explains it, and what they can do about it. Undo sits there right after.
function Ask({ q, k, a, more, tone = null, children = null, aside = null }) {
  return (
    <div className={`nw-ask${tone ? ` is-${tone}` : ''}`} data-ask={k}>
      <dt>{q}</dt>
      <dd><p className="nw-ans"><b>{a}</b>{aside}</p>{more && <p className="nw-hint">{more}</p>}{children && <div className="nw-do">{children}</div>}</dd>
    </div>
  )
}
// Saves an answer and keeps what it was, so the same line can take it back.
function useMark(r) {
  const [was, setWas] = useState(null)
  return { mark: patch => { setWas({ v: said()[r.id] }); say(r.id, patch) }, undo: was && <button type="button" className="nw-link" onClick={() => { unsay(r.id, was.v); setWas(null) }} data-undo>Undo</button> }
}

function InForce({ r, today }) {
  const months = last12(r, today), { store } = useDeals(), { mark, undo } = useMark(r), [form, setForm] = useState(false), [on, setOn] = useState(r.first || ''), note = useNote()
  const save = async e => {
    e.preventDefault(); if (!on) return
    if (r.deal) { const x = await store.approved(r.deal.id, on); if (x && x.ok === false) { note.bad(x.text || 'That didn’t save'); return } } else mark({ at: 'approved', on: today, first: on, need: 'done' })
    setForm(false); note('Saved')
  }
  return (
    <Ask k="force" q="Is it in force?" a={r.force.line} more={r.force.more} tone={r.force.risk ? 'warn' : r.force.on ? 'good' : null} aside={undo}>
      {months.length > 0 && <div className="nw-12-w"><Months list={months} /><span className="nw-mini">last 12 payments</span></div>}
      {r.waiting && !form && <Btn icon={Check} onClick={() => setForm(true)} data-approved>It’s approved</Btn>}
      {form && <form className="nw-inline" onSubmit={save}><label>First payment<input type="date" className="tp-input" value={on} min={addDays(today, -7)} onChange={e => setOn(e.target.value)} required autoFocus data-first-draft /></label><Btn type="submit">Save</Btn><button type="button" className="nw-link" onClick={() => setForm(false)}>Cancel</button></form>}
    </Ask>
  )
}
function Needs({ r }) {
  const { mark, undo } = useMark(r)
  if (!r.need) return null
  return (
    <Ask k="need" q="What does the carrier need?" a={r.need.line} more={r.need.more} tone={r.need.none ? null : 'warn'} aside={undo}>
      {!r.need.none && (r.missed ? <Btn icon={Check} onClick={() => mark({ missed: 'fixed' })} data-fixed>It’s paid now</Btn> : <Btn icon={Check} onClick={() => mark({ need: 'done' })} data-need-done>It’s done</Btn>)}
    </Ask>
  )
}
function NextPay({ r }) {
  const { answerChecks } = useSampleActions(), note = useNote(), c = r.check
  const answer = yes => { answerChecks({ yes: yes ? [r.id] : [], no: yes ? [] : [r.id], draft: c.draft }); if (!yes) say(r.id, { missed: { due: c.draft, until: addDays(c.draft, 31) } }); note('Saved') }
  return (
    <Ask k="next" q="Next payment" a={r.next.on ? <>{r.next.line}{r.next.amt > 0 && <> · <span className="tp-money">{dollars(r.next.amt)}</span></>}</> : r.next.line} more={c ? `Did the one on ${short(c.draft)} go through?` : r.next.more} tone={r.next.late ? 'warn' : null}>
      {c && <><Btn icon={Check} onClick={() => answer(true)} data-went>Yes</Btn><Btn onClick={() => answer(false)} data-didnt>No</Btn></>}
    </Ask>
  )
}
function Pays({ r, today, onAdd }) {
  const p = r.pays, { mark, undo } = useMark(r)
  return (
    <Ask k="pays" q="What does it pay you?" a={p.amt ? <span className="tp-money">{dollars(p.amt)}</span> : p.line} more={p.amt ? [`${p.line}.`, p.more].filter(Boolean).join(' ') : p.more} tone={p.late ? 'warn' : null} aside={undo || (p.amt && !p.late ? <Link to="/pay?open=how" className="nw-link">How it’s worked out</Link> : null)}>
      {p.late && <Btn icon={Check} onClick={() => mark({ paid: { amt: p.amt, on: today } })} data-paid>It paid</Btn>}
      {p.ask && <Btn onClick={onAdd}>Add the product</Btn>}
    </Ask>
  )
}
function OldOne({ r }) {
  const { mark, undo } = useMark(r), [menu, setMenu] = useState(null), o = r.old, now = ['now', 'tried'].includes(o.state)
  return (
    <Ask k="old" q="Old policy to cancel" a={o.line} more={o.more} tone={now ? 'warn' : null} aside={undo}>
      {now && <>
        {o.phone && <a className="tp-btn ov-ghost nw-b" href={telOf(o.phone)} data-call-old><Phone size={16} aria-hidden="true" />Call {o.carrier}</a>}
        <Btn icon={Check} onClick={() => mark({ old: 'done' })} data-old-done>It’s cancelled</Btn>
        <Btn className="is-icon" aria-label="More about the old policy" aria-haspopup="menu" aria-expanded={!!menu} onClick={e => setMenu({ at: beside(e, 'below') })}><Ellipsis size={18} aria-hidden="true" /></Btn>
        <Menu open={!!menu} at={menu?.at} onClose={() => setMenu(null)} label="More about the old policy" rows={[
          { key: 'tried', icon: PhoneOff, label: 'They couldn’t help today', sub: 'It stays here for tomorrow', onClick: () => mark({ old: 'tried' }) },
          { key: 'kept', icon: UserCheck, label: `${r.who} is keeping it`, onClick: () => mark({ old: 'kept' }) }]} />
      </>}
      {o.state === 'kept' && !undo && <button type="button" className="nw-link" onClick={() => mark({ old: 'now' })}>Cancel it after all</button>}
    </Ask>
  )
}

function Story({ r, today, act }) {
  const who = r.name.toLowerCase(), log = (act || []).filter(a => String(a.who || '').toLowerCase() === who && !/packet|hand-?off|review call|save call/i.test(a.text)).map(a => ({ on: /^\d{4}/.test(a.iso || '') ? a.iso.slice(0, 10) : today, text: a.text, at: a.at }))
  const all = storyOf(r, today, SERVICING ? log : [])
  return <Card title="What happened">{all.length ? <ol className="tp-tl fx-tl ck-tl nw-story">{all.map((e, i) => <li key={i} className="done"><i className={`nl-${e.color || 'gray'}`} /><div><b>{e.text}</b><small>{e.on === today ? 'Today' : day(e.on)}</small></div></li>)}</ol> : <p className="nw-quiet">Nothing yet.</p>}</Card>
}

const AppLink = ({ c, who, open, onClose, copy }) => {
  const link = `${window.location.origin}/template/d/client?c=${c.id}`
  return (
    <Drawer open={open} onClose={onClose} title="Send app link" sub={`${who}’s own page: their policy, on their phone`} footer={<Btn blue icon={Copy} onClick={() => { copy(link, 'Link copied'); onClose() }}>Copy link</Btn>}>
      <p className="tp-mid">Copy it and text it to {who} from your phone.</p><p className="tp-sub nw-url">{link}</p>
    </Drawer>
  )
}

// Only with the Servicing switch on (switches.js): the 5 stages, writing to our team, and Lapsed, which starts their save call.
function Team({ c, r }) {
  const { data: threads } = useSampleThreads(), thread = threads.find(t => t.client_id === c.id), box = useTeamMessage(c, thread), { lapse, busy } = useLapse()
  return <>
    {c.track && <StageBlock c={c} />}
    <Card title="Our team" sub="You and the team on this client" aside={!r.ended && !r.missed && <Btn disabled={busy} onClick={() => lapse(c, new Date().toLocaleDateString('en-CA'))}>Lapsed</Btn>}>
      {thread?.messages?.length > 0 && <ol className="tp-tl fx-tl ck-tl">{thread.messages.map(m => <li key={m.id} className="done"><i /><div><b>{m.from === 'me' ? 'You' : 'Our team'}</b><span>{m.text}</span><small>{m.at}</small></div></li>)}</ol>}
      <textarea className="tp-input fx-ta" aria-label="Message the team" placeholder="Write a message…" value={box.text} onChange={e => box.setText(e.target.value)} />
      {box.text.trim() && <Btn disabled={box.busy} onClick={box.submit}>{box.busy ? 'Sending…' : 'Send'}</Btn>}
    </Card>
  </>
}
