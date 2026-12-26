import { useCallback, useRef, useState } from 'react'
import { useDataSource, useSampleActions } from './data'
import { useNote } from './kit'
import { useSendBox } from './useSendBox'
import { agentOpensSaveCall } from './ful/data'
import { answerList } from '../lib/clientCheck.js'
import { nameList } from '../lib/saveWords.js'

// P1273 — what an agent does to a client from any of the client pages (computer, phone, app): mark it Lapsed, answer
// "Still on the books?", write to our team about it. One place, because all three said "done" on real accounts and
// saved nothing. The rule: the page says it's done only after the database said yes. The sample portal keeps its own
// store, and only there does the made-up VA get a made-up save call.
const fullName = c => `${c.client_first_name} ${c.client_last_name}`.trim()

// lapse(client, today): gives back true once it's marked. busy = waiting for the answer.
export function useLapse() {
  const { markLapsed } = useSampleActions()
  const sample = useDataSource() === 'sample'
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const lapse = useCallback(async (c, today) => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    const r = await markLapsed(c.id, today) // real: false (it said why), 'already' or true
    lock.current = false
    setBusy(false)
    if (r === false) return false
    if (sample) agentOpensSaveCall({ who: fullName(c), why: 'lapsed', state: c.state, city: c.city })
    note(r === 'already' ? `${fullName(c)} is already marked. Our team is on it` : `${fullName(c)} marked lapsed. Our team is calling to get it back on`)
    return true
  }, [markLapsed, sample, note])
  return { lapse, busy }
}

// answer([{ draft, clients, fellOff: [ids] }]): one save per draft date, because the server takes one date at a time and
// refuses all of that date when one of its checks has moved on. Says which clients didn't save. Gives back the ids that did.
export function useAnswer() {
  const { answerChecks, clientsAgain } = useSampleActions()
  const sample = useDataSource() === 'sample'
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const answer = useCallback(async groups => {
    if (lock.current) return []
    lock.current = true
    setBusy(true)
    const yes = [], no = [], lost = []
    let why = ''
    for (const g of groups) {
      if (!g.clients.length) continue
      const ids = answerList(g, g.fellOff || [])
      const r = await answerChecks({ ...ids, draft: g.draft }) // real: { ok, why }
      if (r?.ok === false) { lost.push(...g.clients); why = r.why; continue }
      yes.push(...g.clients.filter(c => ids.yes.includes(c.id)))
      no.push(...g.clients.filter(c => ids.no.includes(c.id)))
      if (sample) g.clients.filter(c => ids.no.includes(c.id)).forEach(c => agentOpensSaveCall({ who: fullName(c), why: 'off_books', draft: g.draft, state: c.state, city: c.city }))
    }
    const again = clientsAgain?.()
    if (yes.length + no.length) await again // the answered ones leave the list before anything can be tapped again
    lock.current = false
    setBusy(false)
    const calling = no.length ? `${no.length === 1 ? fullName(no[0]) : `${no.length} clients`}: our team is calling to save ${no.length === 1 ? 'it' : 'them'}` : ''
    if (lost.length) {
      const kept = yes.length + no.length
      note.bad(`Not saved: ${nameList(lost.map(fullName))}. ${why}${kept ? ` The other ${kept === 1 ? 'one is' : `${kept} are`} saved.` : ''}`)
    } else if (no.length) note(`${calling}${yes.length ? `. ${yes.length} still on the books` : ''}`)
    else if (yes.length) note(yes.length === 1 ? `${fullName(yes[0])}: still on the books` : `All ${yes.length} still on the books`)
    return [...yes, ...no].map(c => c.id)
  }, [answerChecks, clientsAgain, sample, note])
  return { answer, busy }
}

// The box under a client: the first message about them starts the chat. A real chat's id is the client's own id, so it
// needs no chat to be there yet. keep(text): where the sample phone keeps a first message.
export function useTeamMessage(c, thread, keep = null) {
  const { sendMessage } = useSampleActions()
  const sample = useDataSource() === 'sample'
  const note = useNote()
  const id = c?.id
  const send = useCallback(async v => {
    if (sample && keep && (!thread || thread.local)) keep(v)
    else if ((await sendMessage(sample ? thread?.id : id, v)) === false) return false
    note('Message sent to the team')
    return true
  }, [sample, keep, thread, sendMessage, id, note])
  return useSendBox(send)
}

// The database only takes messages about clients our team works. The rest get this line instead of a box.
export const noTeam = c => c?.team_works === false
export const noTeamLine = c => `Our team doesn’t get messages about ${c?.client_first_name || 'this client'} here. Write to Ohvara Support in Messages instead.`
