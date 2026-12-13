// twilio-sms-webhook logic, with the database passed in so tests can run it
// without Supabase. No Deno APIs, so node --test can load it.
//
// Order: Twilio's signature first. STOP / START (and Twilio's other opt words)
// only update sms_opt_outs, exactly as before. Any other text (HELP included)
// is a reply: saved once per MessageSid in lead_sms_replies, tied to the newest
// lead with that phone (or none). P890: there is no VA reply inbox. Nobody
// replies by hand, so a reply we can't read (anything but the opt and HELP
// words) on a known lead becomes a call task: a VA callback, due now
// (route_enqueue 'callback', P878's replier rule). A failed enqueue is logged,
// not retried (the reply is already saved). We never reply ourselves:
// the answer is always empty TwiML, and nothing here can send a text.
// Logs carry error text only, never the phone or the message body.
import { readTwilioRequest } from '../_shared/twilio.ts'
import { inboundIntent } from '../recovery-sms/core.ts'
import type { Sorted } from '../_shared/replySort.ts'

export const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>'
export const MAX_BODY = 1600   // Twilio's longest inbound message

type DbError = { message: string; code?: string } | null

export type ReplyRow = { twilio_sid: string; from_phone: string; body: string; lead_id: string | null }

export type Deps = {
  token: string | undefined
  publicUrl: string
  // PromiseLike: supabase-js query builders are thenables, not Promises.
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: DbError }>
  insertReply(row: ReplyRow): PromiseLike<{ error: DbError }>
  log(msg: string): void
  // P1100: sorts a reply to an aged-lead text (keywords + Claude, _shared/replySort.ts). Absent = keywords only.
  sort?(body: string, tz: string, optOutType?: string | null): Promise<Sorted>
}

// P1100: a reply from someone our aged-lead text campaign texted is sorted and routed (reactivation_text_reply):
// the agent as a hot lead, one booking link, booked, paused, or do-not-contact. It never goes to the VA queue and we
// never answer it. Returns null when the number isn't one we texted (the old path takes it), or when the 286
// functions aren't there yet (logged; the old path takes it). 'retry' = a database error: Twilio retries.
async function reactivationReply(form: Record<string, string>, intent: ReturnType<typeof inboundIntent>, deps: Deps): Promise<'done' | 'retry' | null> {
  // "YES" is one of Twilio's opt-in words, but to our campaign it's an interested reply: it still counts as a START
  // above (harmless: the internal DNC stays) and is routed here. START / UNSTOP / HELP / INFO are not replies.
  const word = (form.Body || '').trim().toUpperCase().replace(/[^A-Z]/g, '')
  if (intent === 'help' || (intent === 'start' && word !== 'YES') || !form.From) return null
  // P1163: To = the bank number they replied to; the contact of the agent who texted / called them from it wins.
  const target = await deps.rpc('reactivation_reply_target', { p_phone: form.From, p_to: form.To || null })
  if (target.error) { deps.log(`[twilio-sms-webhook] reactivation_reply_target ${target.error.message}`); return null }
  const t = target.data as { contact_id?: string; tz?: string } | null
  if (!t?.contact_id) return null
  const body = (form.Body || '').slice(0, MAX_BODY)
  let sorted: Sorted
  if (intent === 'stop') sorted = { kind: 'stop', at: null, method: 'keyword' }
  else if (deps.sort) sorted = await deps.sort(body, t.tz || 'America/Chicago', form.OptOutType)
  else sorted = { kind: 'question', at: null, method: 'fallback', note: 'no sorter' }
  const r = await deps.rpc('reactivation_text_reply', {
    p_phone: form.From, p_sid: (form.MessageSid || form.SmsSid || '').trim(), p_body: body, p_kind: sorted.kind,
    p_at: sorted.at, p_method: sorted.method, p_note: sorted.note ?? null, p_to: form.To || null,
  })
  if (r.error) { deps.log(`[twilio-sms-webhook] reactivation_text_reply ${r.error.message}`); return 'retry' }
  return (r.data as { handled?: boolean } | null)?.handled ? 'done' : null
}

// The reply to save for an inbound text, or null when it isn't one: STOP /
// START texts are opt changes, and a text without a sender or MessageSid
// can't be tied to anyone or saved once.
export function replyToSave(form: Record<string, string>, intent: ReturnType<typeof inboundIntent>) {
  if (intent === 'stop' || intent === 'start') return null
  const twilio_sid = (form.MessageSid || form.SmsSid || '').trim()
  const from_phone = (form.From || '').trim()
  if (!twilio_sid || !from_phone) return null
  return { twilio_sid, from_phone, body: (form.Body || '').slice(0, MAX_BODY) }
}

const twiml = () => new Response(EMPTY_TWIML, { headers: { 'Content-Type': 'text/xml' } })
const retry = () => new Response('Error', { status: 500 })   // Twilio retries

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  if (!deps.token) return new Response('Not configured', { status: 503 })
  const { form, ok } = await readTwilioRequest(req, deps.token, deps.publicUrl)
  if (!ok) return new Response('Bad signature', { status: 403 })

  const intent = inboundIntent(form.Body || '', form.OptOutType)
  if ((intent === 'stop' || intent === 'start') && form.From) {
    const { error } = await deps.rpc('sms_set_opt', {
      p_phone: form.From, p_opted_out: intent === 'stop', p_source: intent === 'stop' ? 'STOP' : 'START',
    })
    if (error) {
      deps.log(`[twilio-sms-webhook] sms_set_opt ${error.message}`)
      return retry()
    }
  }

  // P1120: a text to a team agent's own Kinward number goes to that agent (portal + push), not the lead desk.
  if (intent === null && form.To) {
    const sid = (form.MessageSid || form.SmsSid || '').trim()
    if (sid && form.From) {
      const tm = await deps.rpc('team_text_in', { p_to: form.To, p_from: form.From, p_body: (form.Body || '').slice(0, MAX_BODY), p_sid: sid })
      if (tm.error) {
        deps.log(`[twilio-sms-webhook] team_text_in ${tm.error.message}`)
        return retry()
      }
      if (tm.data) return twiml()
    }
  }

  const rx = await reactivationReply(form, intent, deps)
  if (rx === 'retry') return retry()
  if (rx === 'done') return twiml()

  const reply = replyToSave(form, intent)
  if (reply) {
    // P1163: a reply to a bank number lands on the lead of the agent who texted / called them from it.
    const match = form.To
      ? await deps.rpc('lead_sms_match_to', { p_phone: reply.from_phone, p_to: form.To })
      : await deps.rpc('lead_sms_match', { p_phone: reply.from_phone })
    if (match.error) {
      deps.log(`[twilio-sms-webhook] lead_sms_match ${match.error.message}`)
      return retry()
    }
    const { error } = await deps.insertReply({ ...reply, lead_id: typeof match.data === 'string' ? match.data : null })
    // 23505: this MessageSid is already saved (a Twilio retry), so it's done.
    if (error && error.code !== '23505') {
      deps.log(`[twilio-sms-webhook] save reply ${error.message}`)
      return retry()
    }
    const leadId = typeof match.data === 'string' ? match.data : null
    if (!error && leadId && intent === null) {
      const task = await deps.rpc('route_enqueue', {
        p_kind: 'callback', p_lead: leadId, p_phone: reply.from_phone, p_due: new Date().toISOString(),
        p_detail: { why: 'text_reply', twilio_sid: reply.twilio_sid },
      })
      if (task.error) deps.log(`[twilio-sms-webhook] call task ${task.error.message}`)
    }
  }
  return twiml()
}
