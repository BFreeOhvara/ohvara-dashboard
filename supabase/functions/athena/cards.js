// athena — P1235: everything she shows first. Each kind has two halves. build: read how things stand now and say exactly
// what the tap will do (or why it can't be done). run: do it, through the same function the portal's own button calls, as the
// person. The tap builds the card again: if anything on it reads differently, nothing runs and the new card is shown.
import { resultsFor, lockedWhy, followUpPick, listStatus, REMOVED_LABEL, REMOVED_ORDER, peopleWords, CARRIER_CATALOG } from './portal.js'
import { wall, instant, whenWord, dayWord, timeWord, theirZone, calendarOf, plain } from './desk.js'
import { ideaCard } from './ideas.js'
import { handbookCard } from './handbook.js'

const no = error => ({ error })
const usd = n => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/; const DAY = /^\d{4}-\d{2}-\d{2}$/
const today = desk => wall(desk.now, desk.f.tz).slice(0, 10)
const person = (desk, p) => desk.people.find(x => x.ref === p.ref)
const gone = no('That person isn’t on their leads or clients any more.')
const WEEK = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const clock = t => timeWord(`2000-01-01T${t === '24:00' ? '00:00' : String(t).slice(0, 5)}`)
const TIME = { soon: 'That’s less than 15 minutes away or in the past. Pick a later time.', hours: 'That time is outside their booking hours, or on a day they blocked. Pick another time, or change the hours first.', gap: 'That’s within 30 minutes of another call. Pick another time.' }

const lists = async desk => (desk.lists ||= await desk.db.rpc('my_reactivation_lists') || [])
export async function findList(desk, name) {
  const all = await lists(desk); const k = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); const n = k(name); const core = n.split(' ').filter(w => !/^(the|my|a|list|lists|campaign|campaigns|one|leads)$/.test(w)); const has = x => core.length && core.every(w => k(x.name).split(' ').some(y => y.startsWith(w)))
  const l = !n ? all : all.filter(x => k(x.name) === n).length ? all.filter(x => k(x.name) === n) : all.filter(x => k(x.name).includes(n)).length ? all.filter(x => k(x.name).includes(n)) : all.filter(has)   // “the october list” is “October vendor list”
  if (l.length === 1) return { l: l[0] }
  return no(!all.length ? 'They have no campaigns yet. A list has to be uploaded first: open Import leads for them.' : `${l.length ? 'More than one campaign fits' : 'No campaign has that name'}. Theirs: ${all.slice(0, 12).map(x => `“${plain(x.name, 60)}”`).join(', ')}. Ask which. Nothing was done.`)
}
const MODE = { texts: 'Texts only', dialer: 'Calls only', both: 'Calls and texts' }
// The same hours the way the pages keep them ({ Mon: { on, start: '9:00 AM', end } }), for followUpPick. P1274: it got the rows above, so with hours saved it never found a time.
export const pageWeek = f => { const w = week(f); return Object.fromEntries(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => [d, { on: !!w[i + 1], start: w[i + 1] ? clock(w[i + 1][0]) : '', end: w[i + 1] ? clock(w[i + 1][1]) : '' }])) }
const week = f => Object.fromEntries((f.hours || []).map(h => [h.weekday, [String(h.start).slice(0, 5), String(h.end).slice(0, 5)]]))
// Are their hours still what she set? Undo never writes over a newer change.
export const sameWeek = (f, w) => { const n = week(f); return [1, 2, 3, 4, 5, 6, 7].every(d => String(n[d]) === String(w[d])) }
const hoursLine = w => (w ? `${clock(w[0])} to ${w[1] === '24:00' ? 'midnight' : clock(w[1])}` : 'Off')

const RESULT = { sold: 'Sold', follow_up: 'Follow up', not_interested: 'Not interested', no_show: 'No show', no_answer: 'No answer' }
export const SERVICE = { beneficiary_change: 'Change the beneficiary', address_change: 'Change their address', payment_change: 'Change how they pay', draft_date_change: 'Change the draft date', lapse_save: 'Save a policy that’s lapsing', claim_help: 'Help with a claim', carrier_call: 'Call the carrier', other: 'Something else' }

export const CARDS = {
  // ── booking ──
  book: {
    async build(desk, x) {
      const p = person(desk, x); if (!p) return gone
      if (!AT.test(x.at || '')) return no('Ask what day and time.')
      if (p.kind === 'lead' && p.key !== 'follow') return no(`${p.name} is on ${p.status}. Only a Follow up lead or a client can be booked by the agent. ${p.key === 'hot' ? 'For a hot lead: call them, or mark them Follow up first.' : ''}`)
      const at = instant(x.at, desk.f.tz); if (!at) return no('That isn’t a real time.')
      const ok = await desk.db.rpc('athena_time_ok', { p_at: at, p_lead: p.kind === 'lead' ? p.leadId : null }); if (ok !== 'ok') return no(TIME[ok] || 'That time doesn’t work.')
      const z = theirZone(p); const theirs = z ? wall(at, z) : null
      const label = p.kind === 'client' ? plain(x.label || 'Check-in call', 60) : null
      return { p, title: `Book ${p.name}`, yes: 'Book it', payload: { ref: p.ref, at: x.at, ...(label ? { label } : {}) },
        rows: [['When', `${whenWord(x.at)}, your time`], ...(theirs && theirs !== x.at ? [['For them', `${whenWord(theirs)} in ${p.state}`]] : []), ...(label ? [['Call', label], ['Texts', 'None. It goes on your calendar']] : [['They get', 'Our usual booking texts']])], words: null, log: `Booked for ${whenWord(x.at)}` }
    },
    async run(desk, x, c) {
      const at = instant(x.at, desk.f.tz)
      if (c.p.kind === 'lead') await desk.db.rpc('agent_book_lead', { p_lead: c.p.leadId, p_at: at }); else await desk.db.rpc('agent_book_client_call', { p_policy: c.p.policyId, p_at: at, p_label: x.label })
      return { say: `Booked ${c.p.name} for ${whenWord(x.at)}.` }
    },
  },
  free: {
    async build(desk, x) {
      const p = person(desk, x); if (!p) return gone
      if (!p.leadId || p.key !== 'booked' || !p.L?.apptAt) return no(`${p.name} has no appointment to move.`)
      if (p.L.apptAt < wall(new Date(desk.now.getTime() - 30 * 6e4), desk.f.tz)) return no(`${p.name}’s appointment time has passed. Mark how it went instead.`)
      return { p, title: `Free up ${p.name}’s appointment?`, yes: 'Free it up', payload: { ref: p.ref },
        rows: [['Now', whenWord(p.L.apptAt)], ['Then', 'That time opens on your calendar'], ['They get', 'A text saying you can’t make it, with a link to pick a new time']], log: `Can’t make ${whenWord(p.L.apptAt)}. They get a link to pick a new time` }
    },
    async run(desk, x, c) { await desk.db.rpc('agent_cant_make_it', { p_lead: c.p.leadId }); return { say: `Done. ${c.p.name} gets a text with a link to pick a new time.` } },
  },
  // ── how a call went ──
  result: {
    async build(desk, x) {
      const p = person(desk, x); if (!p) return gone
      if (!p.leadId || !p.L) return no(`${p.name} is a client, not a lead. There is no result to mark.`)
      if (!RESULT[x.result]) return no('Sold, Follow up, Not interested, No show or No answer?')
      const now = wall(desk.now, desk.f.tz); const L = p.hot ? { ...p.L, hot: true } : p.L
      const can = [...resultsFor(L, now), ...(p.hot ? ['no_answer'] : [])]
      if (!can.includes(x.result)) return no(can.length ? `${p.name} can only be marked ${can.map(k => RESULT[k]).join(', ')} right now.` : `${lockedWhy(L, now) || `${p.name} is with our team right now, so there is no result to mark`}.`)
      const base = { p, title: `Mark ${p.name} ${RESULT[x.result]}`, yes: 'Save it', payload: { ref: p.ref, result: x.result }, log: RESULT[x.result] }
      if (x.result === 'sold') {
        const ap = Math.round(Number(String(x.premium ?? '').replace(/[$,\s]/g, '')) * 100) / 100
        if (!(ap > 0)) return no('Ask for the yearly premium.')
        if (ap > 1e7) return no('That premium is too big. Ask again.')
        const k = s => s.toLowerCase().replace(/[^a-z]/g, ''); const said = plain(x.carrier, 60)
        const carrier = said ? CARRIER_CATALOG.find(c => k(c.name) === k(said))?.name || CARRIER_CATALOG.filter(c => k(said).length > 3 && k(c.name).includes(k(said))).map(c => c.name)[0] || said : null
        return { ...base, yes: 'Save the sale', payload: { ...base.payload, premium: ap, carrier }, rows: [['Yearly premium', usd(ap)], ['Carrier', carrier || 'Not given'], ['After that', 'It’s final, and it counts on your numbers']], log: 'Sold' }
      }
      if (x.result === 'follow_up') {
        if (x.at && !AT.test(x.at) && !DAY.test(x.at)) return no('That needs a day.')
        let at = AT.test(x.at || '') ? x.at : null
        if (!at) {
          const appts = calendarOf(desk, today(desk), '9999-12-31').map(c => ({ iso: instant(c.at, desk.f.tz), ref: c.lead, label: c.what }))
          at = followUpPick(L, { appts, settings: { timeZone: desk.f.tz, week: pageWeek(desk.f) }, date: x.at || null, now })?.at || null
        }
        if (!at) return no('No open time was found. Ask for a day and time.')
        if (instant(at, desk.f.tz) <= desk.now.toISOString()) return no('The follow-up has to be in the future. Ask for a day.')
        return { ...base, payload: { ...base.payload, at }, rows: [['Follow-up call', `${whenWord(at)}, your time`], ['Goes on', 'Your calendar']], log: `Follow up on ${whenWord(at)}` }
      }
      if (x.result === 'not_interested') { const why = plain(x.reason, 300) || 'Said not interested on the call'; return { ...base, payload: { ...base.payload, reason: why }, rows: [['Reason', why], ['After that', 'It’s final. Calls and texts to them stop']] } }
      if (x.result === 'no_show') return { ...base, rows: [['Missed', p.L.apptAt ? whenWord(p.L.apptAt) : 'Their appointment'], ['After that', 'We text them a link to rebook, and call them'], ['Undo', 'For 15 minutes, until the text goes out']] }
      return { ...base, rows: [['After that', 'We text them that you tried to call, unless one went out in the last hour'], ['Undo', 'For 5 minutes']] }
    },
    async run(desk, x, c) {
      const id = c.p.leadId; const nm = c.p.name
      if (x.result === 'sold') { await desk.db.rpc('lead_mark_sold', { p_lead: id, p_ap: x.premium, p_carrier: x.carrier, p_product: null, p_note: null })
        // P1281: a card can't hold the question, so one link opens it. Only where it's on for them.
        const ask = await desk.db.rpc('old_call_preview', { p: { lead_id: id } }).catch(() => null)
        return { say: `Saved. ${nm} is Sold at ${usd(x.premium)} a year.${ask?.on && !ask.already ? ' Do they have an old policy to cancel?' : ''}`, ...(ask?.on && !ask.already ? { link: `path:/agent?oldask=${id}` } : {}) } }
      if (x.result === 'follow_up') { await desk.db.rpc('set_inbound_outcome', { p_lead: id, p_outcome: 'follow_up', p_note: null, p_follow_up_at: instant(x.at, desk.f.tz), p_reason: null }); return { say: `Saved. ${nm} is on Follow up for ${whenWord(x.at)}.` } }
      if (x.result === 'not_interested') { await desk.db.rpc('set_inbound_outcome', { p_lead: id, p_outcome: 'not_interested', p_note: null, p_follow_up_at: null, p_reason: x.reason }); return { say: `Saved. ${nm} is Not interested.` } }
      if (x.result === 'no_show') { const r = await desk.db.rpc('lead_mark_no_show', { p_lead: id }); if (r?.recorded === false) throw say('That no-show was already marked.'); return { say: `Saved. We’ll get ${nm} rebooked.`, undo: { rpc: 'lead_undo_no_show', args: { p_lead: id } } } }
      const r = await desk.db.rpc('reactivation_hot_no_answer', { p_lead: id })
      return { say: r?.next === 'texts' ? `Saved. ${nm} gets a text that you tried.` : `Saved. No text goes to ${nm} this time.`, undo: { rpc: 'reactivation_hot_no_answer_undo', args: { p_lead: id } } }
    },
  },
  // ── campaigns and the Dialer ──
  start_campaign: {
    async build(desk, x) {
      const { l, error } = await findList(desk, x.list); if (error) return no(error)
      if (l.status !== 'draft') return no(`“${plain(l.name, 80)}” is already ${listStatus(l)[1].toLowerCase()}.`)
      const d = await desk.db.rpc('my_dialer'); const plan = d?.subscription?.status
      if (!['active', 'canceling'].includes(plan)) return { ...no('Their weekly Dialer + Text plan isn’t on, and starting it is a payment, which you can’t make. Say so. A button to Billing is shown.'), go: 'p-billing' }
      if (!(l.callable > 0)) return no('Nobody on that list can be contacted.')
      const texts = l.mode !== 'dialer'; const body = texts ? await desk.admin('athena_first_text', { p_agent: desk.me, p_type: l.lead_type }) : null
      const out = REMOVED_ORDER.filter(k => l.removed?.[k] > 0).map(k => `${l.removed[k]} ${REMOVED_LABEL[k].replace(/\s*\(.*\)/, '').replace(/^./, c => c.toLowerCase())}`)
      return { title: 'Start this campaign?', who: plain(l.name, 80), yes: 'Start it', payload: { list: l.name, id: l.id }, words: body,
        rows: [['List', plain(l.name, 80)], ['Who', `${l.callable} of ${peopleWords(l.uploaded)}`], ['Left out', out.join(', ') || 'Nobody'], ['How', MODE[l.mode] || MODE.texts],
          ...(texts ? [['First text', d.texting_live ? 'The words above, at 9 AM where each person lives' : 'Once texting is on']] : []), ['Cost', 'Covered by your weekly plan. Your card gets a $1 check that’s released right away']], log: `Campaign started, ${peopleWords(l.callable)}` }
    },
    async run(desk, x) { const r = await desk.db.fn('lead-spend', { action: 'reactivation_start', list_id: x.id }); if (!r?.ok) throw Object.assign(say('Your bank wants to confirm it’s you. Start it from the campaign page.'), { go: 'p-texts' }); return { say: `“${plain(x.list, 80)}” is started.`, go: 'p-texts' } },
  },
  campaign_mode: {
    async build(desk, x) {
      const { l, error } = await findList(desk, x.list); if (error) return no(error)
      if (!MODE[x.mode]) return no('Calls, texts, or both?')
      if (l.mode === x.mode) return no(`“${plain(l.name, 80)}” is already on ${MODE[x.mode].toLowerCase()}.`)
      return { title: `Switch “${plain(l.name, 80)}”?`, who: plain(l.name, 80), yes: 'Switch it', payload: { list: l.name, id: l.id, mode: x.mode }, rows: [['Now', MODE[l.mode] || MODE.texts], ['Then', MODE[x.mode]], ...(x.mode === 'dialer' ? [['Texts', 'Any waiting to go out are canceled']] : [])], log: `Switched to ${MODE[x.mode].toLowerCase()}` }
    },
    async run(desk, x) { await desk.db.rpc('reactivation_set_mode', { p_list: x.id, p_mode: x.mode }); return { say: `Done. It’s on ${MODE[x.mode].toLowerCase()} now.` } },
  },
  merge_campaigns: {
    async build(desk, x) {
      const a = await findList(desk, x.list); if (a.error) return a; const b = await findList(desk, x.into); if (b.error) return b
      if (a.l.id === b.l.id) return no('Those are the same campaign. Ask which two.')
      if (a.l.lead_type !== b.l.lead_type) return no('Those two are different lead types, so they can’t be merged.')
      return { title: 'Merge these campaigns?', who: plain(b.l.name, 80), yes: 'Merge them', payload: { list: a.l.name, into: b.l.name, from: a.l.id, to: b.l.id },
        rows: [['Move', `${peopleWords(a.l.callable)} from “${plain(a.l.name, 60)}”`], ['Into', `“${plain(b.l.name, 60)}”, ${listStatus(b.l)[1].toLowerCase()}`], ...(a.l.status === 'draft' && b.l.status !== 'draft' ? [['So', 'Those people start getting contacted']] : []), ['Undo', 'There isn’t one']], log: `“${plain(a.l.name, 60)}” merged in` }
    },
    async run(desk, x) { const r = await desk.db.rpc('reactivation_merge', { p_into: x.to, p_from: [x.from] }); return { say: `Merged. ${peopleWords(r?.moved || 0)} moved${r?.duplicates ? `, ${r.duplicates} already there` : ''}.` } },
  },
  dialer: {
    async build(desk) {
      const d = await desk.db.rpc('my_dialer')
      if (!d?.live) return no('The Dialer isn’t on yet.')
      if (!['active', 'canceling'].includes(d.subscription?.status)) return { ...no('Their weekly Dialer + Text plan isn’t on, and turning it on is a payment, which you can’t make. A button to Billing is shown.'), go: 'p-billing' }
      if (d.session) return { ...no('A Dialer session is already running. A button to the Dialer is shown.'), go: 'p-dialer' }
      if (!d.cell) return { ...no('They need a verified cell first. A button to the Dialer is shown, where they can add one.'), go: 'p-dialer' }
      if (!(d.ready > 0)) return no('Nobody is ready to call right now: it’s outside calling hours for everyone left, or the list is worked through.')
      const left = Math.max(0, (d.usage?.included || 0) - (d.usage?.minutes || 0))
      return { title: 'Start calling?', who: 'Dialer', yes: 'Ring my phone', payload: {}, rows: [['Rings', `Your cell ending ${String(d.cell).slice(-4)}. Press 1 to start`], ['Ready now', peopleWords(d.ready)], ['Hours left this week', `${Math.floor(left / 60)} h ${Math.round(left % 60)} min`]], loose: [1, 2], log: 'Dialer started' }
    },
    async run(desk) { await desk.db.fn('dialer-call', { action: 'start', via: 'desktop' }); return { say: 'Your phone is ringing. Pick up and press 1.', go: 'p-dialer' } },
  },
  // ── their own settings ──
  live: {
    async build(desk, x) {
      const v = desk.f.live || {}; if (!desk.f.products?.leads) return no('Live transfers come with Fresh leads, which they don’t have.')
      if (typeof x.on !== 'boolean') return no('On or off?')
      if (!!v.on === x.on) return no(`Live transfers are already ${x.on ? 'on' : 'off'}.`)
      const m = x.on ? null : Math.round(Number(x.minutes)) || null; if (m && (m < 5 || m > 1440)) return no('Between 5 minutes and a day.')
      return { title: `Turn live transfers ${x.on ? 'on' : 'off'}?`, who: 'Live transfers', yes: x.on ? 'Turn on' : 'Turn off', payload: { on: x.on, minutes: m }, rows: [['Then', x.on ? 'We can ring you with someone on the line' : 'We book people instead of ringing you'], ...(m ? [['Back on', `In ${m >= 60 ? `${Math.round(m / 6) / 10} hours` : `${m} minutes`}`]] : [])], log: `Turned ${x.on ? 'on' : 'off'}` }
    },
    async run(desk, x) { await desk.db.rpc('set_live_transfers', { p_on: x.on, p_minutes: x.minutes }); return { say: `Live transfers are ${x.on ? 'on' : 'off'}.`, undo: { rpc: 'set_live_transfers', args: { p_on: !x.on, p_minutes: null } } } },
  },
  hours: {
    async build(desk, x) {
      const now = week(desk.f); const next = { ...now }; const ch = x.days || []
      if (!ch.length || ch.some(d => !WEEK[d.day])) return no('Which days, and what hours?')
      for (const d of ch) {
        if (!d.open) { delete next[d.day]; continue }
        if (!/^\d{2}:\d{2}$/.test(d.start || '') || !/^\d{2}:\d{2}$/.test(d.end || '') || d.start >= d.end) return no('Ask what time they start and stop that day.')
        next[d.day] = [d.start, d.end]
      }
      if (!Object.keys(next).length) return no('That would leave no days open. To stop for a while, they can pause on Billing.')
      const moved = [1, 2, 3, 4, 5, 6, 7].filter(d => String(now[d]) !== String(next[d])); if (!moved.length) return no('Those are already their hours.')
      return { title: 'Change your booking hours?', who: 'Booking hours', yes: 'Save hours', payload: { days: ch, was: now, next }, rows: [...moved.map(d => [WEEK[d], `${hoursLine(now[d])} → ${hoursLine(next[d])}`]), ['Already booked', 'Stays where it is']], log: 'Booking hours changed' }
    },
    async run(desk, x) { await desk.db.rpc('save_my_agent_settings', { p: { working_hours: toWeek(x.next) } }); return { say: 'Your booking hours are saved.', undo: { rpc: 'save_my_agent_settings', args: { p: { working_hours: toWeek(x.was) } }, week: x.next } } },
  },
  day_off: {
    async build(desk, x) {
      if (!DAY.test(x.day || '') || x.day < today(desk)) return no('Which day?')
      if ((desk.f.blocked || []).includes(x.day)) return no(`${dayWord(x.day)} is already blocked.`)
      const l = calendarOf(desk, x.day, x.day).filter(c => c.lead && instant(c.at, desk.f.tz) > desk.now.toISOString())
      return { title: `Block ${dayWord(x.day)}?`, who: dayWord(x.day), yes: 'Block the day', payload: { day: x.day, move: l.map(c => c.lead) },
        rows: [['Bookings', 'Nothing new that day'], ...(l.length ? [['Already booked', l.map(c => `${c.name}, ${timeWord(c.at)}`).join('; ')], ['They get', 'A text saying you can’t make it, with a link to pick a new time']] : [['Already booked', 'Nobody']])], log: `Day blocked${l.length ? `, ${l.length} moved` : ''}` }
    },
    async run(desk, x) { await desk.db.rpc('agent_block_day', { p_day: x.day, p_move: x.move }); return { say: `${dayWord(x.day)} is blocked.`, ...(x.move.length ? {} : { undo: { rpc: 'agent_unblock_day', args: { p_day: x.day } } }) } },
  },
  // ── asking people ──
  service: {
    async build(desk, x) {
      const p = person(desk, x); if (!p) return gone
      if (!p.policyId) return no(`${p.name} isn’t a client yet.`)
      if (!desk.f.products?.servicing) return no('Our team services clients on the Servicing plan, which they don’t have.')
      if (!SERVICE[x.kind]) return no('Ask what they need done.')
      const note = plain(x.note, 1000); if (x.kind === 'other' && !note) return no('Ask what our team should do.')
      const when = ['morning', 'afternoon', 'evening'].includes(x.best_time) ? x.best_time : null
      return { p, title: `Ask our team to help ${p.name}?`, yes: 'Send it', words: note || null, payload: { ref: p.ref, kind: x.kind, note, best_time: when }, rows: [['What', SERVICE[x.kind]], ['Client', `${p.name}, ${p.C.carrier_name}`], ...(when ? [['Best time', when.replace(/^./, c => c.toUpperCase())]] : [])], log: `Asked our team: ${SERVICE[x.kind].toLowerCase()}` }
    },
    async run(desk, x, c) { await desk.db.rpc('agent_submit_service_request', { p_policy: c.p.policyId, p_kind: x.kind, p_note: x.note || null, p_best_time: x.best_time }); return { say: 'Sent to our team.' } },
  },
  support: {
    async build(desk, x) { const t = String(x.text || '').trim().slice(0, 2000); if (!t) return no('Ask what to tell our team.'); return { title: 'Message our team?', who: 'Our team', yes: 'Send it', words: t, payload: { text: t }, rows: [['To', 'Ohvara support'], ['Reply', 'Comes to your Messages']], log: 'Message sent' } },
    async run(desk, x) { await desk.db.insert('direct_messages', { agent_id: desk.me, peer_id: null, sender_id: desk.me, body: x.text }); return { say: 'Sent. Their answer comes to your Messages.' } },
  },
  invite: {
    async build(desk, x) {
      if (!desk.f.team) return no('Only a Team Leader can invite agents.')
      const to = String(x.email || '').trim().toLowerCase(); if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(to)) return no('Ask for their email address.')
      if (!desk.tapping && !desk.text.toLowerCase().includes(to) && !desk.history.some(m => m.role === 'you' && m.text.toLowerCase().includes(to))) return no('They never typed that email address. Ask for it.')
      return { title: 'Invite this agent?', who: to, yes: 'Send the invite', payload: { email: to }, rows: [['To', to], ['Joins', plain(desk.f.team.name, 80)], ['They get', 'An email with a link to sign up']], log: 'Invite sent' }
    },
    async run(desk, x) { await desk.db.fn('send-agent-invite', { action: 'send', channel: 'email', to: x.email, team: true }); return { say: `Invite sent to ${x.email}.` } },
  },
  idea: ideaCard,
  handbook: handbookCard,
}
const toWeek = w => Object.entries(w).map(([d, [start, end]]) => ({ weekday: Number(d), start, end }))
export const say = m => Object.assign(new Error(m), { shown: true })
// What the person saw. Counts that move by the minute (Dialer ready, hours left) don't make a new card.
export const print = (c, tz) => JSON.stringify([tz, c.title, c.words || null, c.rows.filter((_, i) => !(c.loose || []).includes(i)), c.payload])

export async function show(desk, kind, input) {
  if (desk.voice?.count >= 3 || desk.cards.filter(c => c.type === 'show').length >= 3) return no('Three at a time. Let them settle those first.')
  const c = await CARDS[kind].build(desk, input)
  if (c.error) { if (c.go) desk.goes.add(c.go); return no(c.error) }
  const id = await desk.admin('athena_act', { p: { agent_id: desk.me, message_id: desk.msg || null, kind, status: 'waiting', who: c.p?.name || c.who, words: c.log, lead_id: c.p?.leadId || null, policy_id: c.p?.policyId || null, payload: c.payload, print: print(c, desk.f.tz) } })
  desk.cards.push({ type: 'show', action_id: id, ref: c.p?.ref, title: c.title, ...(c.words ? { words: c.words } : {}), ...(c.lines ? { lines: c.lines } : {}), rows: c.rows, yes: c.yes })
  return { waiting: `Not done yet. The card shows exactly what happens; they tap “${c.yes}” to do it.`, card: [c.title, ...(c.lines || []), ...c.rows.map(r => r.join(': '))].join('. ') }
}
