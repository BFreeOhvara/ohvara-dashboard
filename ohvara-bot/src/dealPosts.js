// P1282 — deals submitted in Ohvara, posted in the team's WhatsApp group. The only thing this bot ever writes there.
// The database holds the list and every rule (deal_wa_next in 408_p1282_submit_deal.sql): once per deal, 20 seconds apart,
// 60 a day, 12 hours late at most, never one somebody already typed, and only in the group whose id is saved with the switch.
// This file sends what it's handed, waits for WhatsApp to say it arrived, and reports back. Not sure if it arrived = it says
// so and it's never sent again. The message's id is saved before it's sent, so a restart in the middle can't send twice.
import { randomBytes } from 'node:crypto'
import { rpc } from './services.js'
import { alert, health, note } from './deals.js'

export const BOOT = randomBytes(6).toString('hex')           // this run of the bot
export const newId = () => '3EB0' + randomBytes(9).toString('hex').toUpperCase()      // the shape WhatsApp Web's own ids have
const GROUP = /^[0-9-]{8,40}@g\.us$/
const SETTLE = 20 * 1000                                      // after connecting: let WhatsApp hand over what it kept first
const ACK_MS = 30 * 1000

// Wait for WhatsApp's own "got it" for one message id: 'ok', 'refused', or 'unsure' when it says nothing.
export function arrival(sock, id, ms = ACK_MS) {
  let done
  const p = new Promise(res => { done = res })
  const on = node => { if (node?.attrs?.id === id) done(node.attrs.error ? 'refused' : 'ok') }
  sock.ws.on('CB:ack,class:message', on)
  const t = setTimeout(() => done('unsure'), ms); t.unref?.()
  return { wait: p.finally(() => { clearTimeout(t); sock.ws.off('CB:ack,class:message', on) }), give: done }
}

// What an error on the way out means. Everything the library asks WhatsApp before the message itself (who's in the group,
// their keys) fails with one of these, so the message surely never left. Anything else: nobody knows.
export function meaning(e) {
  const code = Number(e?.output?.statusCode ?? e?.data ?? 0)
  if (code === 428 || code === 429) return 'no'                          // not connected / asked too often: try again later
  if ([401, 403, 404, 406].includes(code)) return 'refused'              // not in the group any more, or not allowed to write
  return 'unsure'
}

export async function sendOne(sock, job, { ackMs = ACK_MS } = {}) {
  if (!GROUP.test(job.jid || '')) return 'refused'
  const key = { remoteJid: job.jid, fromMe: true, id: job.wa_id }
  const id = job.do === 'post' ? job.wa_id : newId()
  const content = job.do === 'post' ? { text: job.text } : job.do === 'edit' ? { text: job.text, edit: key } : { delete: key }
  const got = arrival(sock, id, ackMs)
  try { await sock.sendMessage(job.jid, content, { messageId: id, linkPreview: null }) } catch (e) {
    const how = meaning(e); got.give(how); await got.wait
    health.deal_posts_error = String(e?.message || e).replace(/\d[\d@.:_-]{4,}\S*/g, '#').slice(0, 120)
    return how
  }
  return got.wait
}

const FAILED = {
  unsure: 'I sent a deal to the WhatsApp group but can\'t tell if it arrived. Check the group. If it isn\'t there, post it by hand. I won\'t send it again.',
  refused: 'WhatsApp didn\'t let me post a deal in the group. Check that my number is still in the group and allowed to write. Discord and the leaderboard have the deal.',
  gave_up: 'I tried to post a deal in WhatsApp for a while and couldn\'t. I\'ve stopped trying that one. Discord and the leaderboard have it.',
}

let busy = false; let rest = 0; let told = null; let quietErr = 0
// Every 15 seconds. wa: whatsapp.js's state. Everything else can be swapped in the tests.
export async function postDeals(wa, { ask = rpc, tell = alert, send = sendOne, now = Date.now() } = {}) {
  if (busy || now < rest || health.whatsapp !== 'open' || !wa.sock || !wa.openAt || now - wa.openAt < SETTLE) return null
  busy = true
  try {
    const job = await ask('deal_wa_next', { p_boot: BOOT, p_group: wa.group, p_new: newId() })
    for (const t of job?.tell || []) await tell('whatsapp_posts', t)
    health.deal_posts = job?.group === false ? 'reading a different group than the one saved for posting' : job?.off ? 'off' : job?.full ? 'full for today' : 'on'
    if (job?.group === false) { if (told !== wa.group) { told = wa.group; await tell('whatsapp_posts', 'I\'m not posting deals in WhatsApp: the group I read isn\'t the one saved for posting. Discord and the leaderboard keep working.') } return job }
    if (!job?.do) return job
    if (job.jid !== wa.group) { await ask('deal_wa_done', { p_deal: job.deal, p_did: job.do, p_how: 'no' }); return job }
    const how = await send(wa.sock, job)
    if (how === 'no') rest = now + 2 * 60 * 1000
    const state = await ask('deal_wa_done', { p_deal: job.deal, p_did: job.do, p_how: how, p_said: job.text || null })
    if (how === 'ok') { health.deal_posts_sent = (health.deal_posts_sent || 0) + (job.do === 'post' ? 1 : 0); health.deal_posts_last = `${job.do} ${new Date().toISOString()}` }
    else if (job.do === 'post' && how !== 'no') await tell('whatsapp_posts', FAILED[how])
    else if (job.do === 'post' && state === 'skipped') await tell('whatsapp_posts', FAILED.gave_up)
    return { ...job, how }
  } catch (e) {
    // the bot can be newer than the database for a minute after shipping: say it once an hour, not every 15 seconds
    if (now - quietErr > 3600000) { quietErr = now; note(e, 'deal posts') }
    return null
  } finally { busy = false }
}
export const forTests = () => { busy = false; rest = 0; told = null; quietErr = 0 }

// ── Once, before the switch goes on: prove it can post, in a group of its own with nobody else in it. ────────────────────────────
// Bot state 'p1282_own_group' = { go: true }. It makes the group, checks it's alone in there, posts, edits, deletes, leaves,
// and writes down how each step went. If it stops halfway, the next run only leaves the group.
const KEY = 'p1282_own_group'
const WORDS = ap => `\u{1F389} New deal\nTest Agent\n$${ap} AP\nDrafts Jan 3\nTransamerica\nSubmitted in Ohvara`
let trying = false
export async function ownGroupTest(wa, { ask = rpc, send = sendOne, pause = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  if (trying || health.whatsapp !== 'open' || !wa.sock || !wa.openAt || Date.now() - wa.openAt < SETTLE) return null
  trying = true
  let st = null
  const save = more => { st = { ...st, ...more }; return ask('team_bot_state_put', { p_key: KEY, p_value: st }) }
  try {
    st = await ask('team_bot_state_get', { p_key: KEY })
    if (!st?.go || st.done_at) return null
    const steps = { ...st.steps }
    if (!st.jid) {
      if (st.started_at) { await save({ done_at: new Date().toISOString(), error: 'It stopped while making the group.' }); return st }
      await save({ started_at: new Date().toISOString() })
      const g = await wa.sock.groupCreate('Ohvara bot test', [])
      if (!GROUP.test(g?.id || '') || g.id === wa.group) throw new Error('WhatsApp made no new group')
      await save({ jid: g.id })
      steps.made = 'ok'
      const inside = (await wa.sock.groupMetadata(g.id)).participants.length
      steps.people = inside
      if (inside !== 1) throw new Error(`There are ${inside} people in it`)
      const id = newId()
      for (const [name, job] of [['post', { do: 'post', text: WORDS('1,176') }], ['edit', { do: 'edit', text: WORDS('1,200') }], ['delete', { do: 'delete' }]]) {
        steps[name] = await send(wa.sock, { ...job, jid: g.id, wa_id: id }); await save({ steps })
        if (steps[name] !== 'ok') break
        await pause(4000)
      }
    }
    await wa.sock.groupLeave(st.jid); steps.left = 'ok'
    await save({ steps, done_at: new Date().toISOString() })
  } catch (e) {
    const error = String(e?.message || e).slice(0, 200)
    if (st?.jid && st.jid !== wa.group) await wa.sock.groupLeave(st.jid).then(() => { st.left = true }, () => {})
    if (st?.go) await save({ error, done_at: new Date().toISOString() }).catch(() => {})
    note(e, 'own group test')
  } finally { trying = false }
  return st
}
