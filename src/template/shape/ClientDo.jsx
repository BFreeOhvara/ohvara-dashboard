import { targetOf } from '../../lib/deedstoneCall'
import { CallBtn } from './people'
import { Btn } from './ui'

// P1302 — the one thing to do about a policy that needs them (book.js says why): call, cancel the old one, or ask the carrier where the money is. The same
// button on Overview and on Clients. Nothing to do, nothing here.
const targetFor = r => targetOf('client', r.client || { id: r.id, client_first_name: r.who, client_last_name: '', client_phone: r.phone })
export function ClientDo({ r, blue = false }) {
  if (r.tab !== 'needs') return null
  if (['now', 'tried'].includes(r.old.state) && !r.missed && (!r.need || r.need.none)) return <Btn to={r.to} blue={blue}>Cancel the old one</Btn>
  if (r.pays.late && !r.missed && (!r.need || r.need.none)) return <Btn to={r.to} blue={blue}>Ask about it</Btn>
  return r.phone ? <CallBtn name={r.name} target={targetFor(r)} blue={blue} /> : <Btn to={r.to} blue={blue}>{r.missed ? 'Get it paid' : 'See what’s needed'}</Btn>
}
