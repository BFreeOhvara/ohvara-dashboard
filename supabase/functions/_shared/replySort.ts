// P1100 — sort one reply to an aged-lead text. Classify only: the system never chats with the lead.
//
//   interested  "yes", "call me", "how much"            → the agent (hot lead) or ONE booking link
//   time        names a day/time ("tomorrow at 3")      → booked at that time (at = ISO, UTC)
//   question    anything we can't read for sure          → the agent, as a hot lead
//   not_now     "not now", "maybe later", "busy"         → paused, one check-in after 30 days
//   no          "no", "not interested", "remove me"      → internal DNC forever
//   stop        STOP and Twilio's opt-out words          → internal DNC forever
//   wrong_number                                         → internal DNC forever
//
// Keywords first (cheap, certain). Times and anything unclear go to a small Claude classifier (the caller passes
// `ai`; the edge function uses Claude Haiku). No classifier, or it fails: a time becomes "interested" and anything
// else becomes "question" (both reach the agent, never lost). No Deno APIs, so node --test can load it.
import { inboundIntent } from '../recovery-sms/core.ts'

export type ReplyKind = 'interested' | 'time' | 'question' | 'not_now' | 'no' | 'stop' | 'wrong_number'
export type Sorted = { kind: ReplyKind; at: string | null; method: 'keyword' | 'ai' | 'fallback'; note?: string }
export type Ai = (system: string, user: string) => Promise<string>

const clean = (s: string) => (s || '').trim().replace(/\s+/g, ' ')

const WRONG = /\b(wrong (number|person|#)|you have the wrong|not (my|the right) (number|person|name)|(no ?one|nobody) (here )?(by|named|with) that name|i don'?t know (a|any|who) )/i
const NO_WHOLE = /^(no|nope|nah|naw|no thanks?|no thank you|no sir|no ma'?am|not interested|i'?m not interested|no longer interested|remove me|remove|take me off( your list)?|leave me alone|lose my number|(please )?(do not|don'?t) (text|contact|call|message)( me)?( again)?|stop texting( me)?|already (have|got) (it|one|coverage|insurance|a policy))[.!\s]*$/i
const NO_PART = /\b(not interested|remove me|take me off|stop texting|(do not|don'?t) (text|contact|message) me|lose my number|leave me alone)\b/i
const TIME = /\b\d{1,2}(:\d{2})?\s*(am|pm|a\.m\.?|p\.m\.?)(?![a-z])|\b(noon|this morning|this afternoon|this evening|tonight)\b/i
const DAY = /\b(today|tomorrow|tmrw|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu|thurs?|fri|sat|sun)\b/i
const NOT_NOW = /\b(not (right )?now|maybe later|later|not a good time|bad time|busy|another time|some other time|next (week|month|year)|after the holidays|in a (few|couple) (days|weeks|months)|not yet|not at the moment)\b/i
const YES_WHOLE = /^(yes|yes please|yeah|yea|yep|yup|ya|ye|sure|ok|okay|k|please|interested|i'?m interested|still interested|call me|please call( me)?|give me a call|how much|how much\?|what'?s the (price|cost)|price|quote|send (me )?(a )?quote|i want a quote|y)[.!?\s]*$/i
const YES_PART = /\b(call me|give me a call|how much|still interested|i'?m interested|interested|i'?d like (a|to)|send me (info|a quote|the quote)|what'?s the (price|cost))\b/i

// The sure cases. null = ask the classifier. needsTime = the reply names a time (the classifier reads it).
export function keywordSort(body: string, optOutType?: string | null): { kind: ReplyKind } | { ask: true; time: boolean } {
  const t = clean(body)
  if (inboundIntent(t, optOutType) === 'stop') return { kind: 'stop' }
  if (!t) return { kind: 'question' }
  if (WRONG.test(t)) return { kind: 'wrong_number' }
  if (NO_WHOLE.test(t) || NO_PART.test(t)) return { kind: 'no' }
  const time = TIME.test(t) || (DAY.test(t) && !NOT_NOW.test(t))
  if (time) return { ask: true, time: true }
  if (NOT_NOW.test(t)) return YES_PART.test(t) ? { ask: true, time: false } : { kind: 'not_now' }   // "call me later" → ask
  if (YES_WHOLE.test(t) || YES_PART.test(t)) return { kind: 'interested' }
  return { ask: true, time: false }
}

// "2026-12-01T15:00" in tz → ISO UTC. null when it can't be read.
export function localToUtc(local: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(local || '')
  if (!m) return null
  const [y, mo, d, h, mi] = m.slice(1).map(Number)
  const guess = Date.UTC(y, mo - 1, d, h, mi)
  const offset = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(at)).map(x => [x.type, x.value]))
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at
  }
  try {
    let at = guess - offset(guess)
    at = guess - offset(at)                       // second pass across a clock change
    return Number.isFinite(at) ? new Date(at).toISOString() : null
  } catch { return null }
}

// The local "now" the classifier reads named times against.
export function localNow(now: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'long', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]))
  return `${p.weekday} ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

export const CLASSIFIER_SYSTEM = `You sort one text-message reply from a person who once asked about life insurance and was just texted by an insurance agent's office.
Answer with JSON only: {"kind": "...", "at": "YYYY-MM-DDTHH:MM" or null}.
kind is exactly one of:
- "interested": wants a call, wants a price, says yes, asks to be called.
- "time": names a specific day and/or time for a call. Put that moment in "at" as local time (the person's own time zone), reading words like "tomorrow" or "Tuesday" against the local now given. If no clock time is named, use 10:00 for morning, 14:00 for afternoon, 17:00 for evening, else 12:00.
- "question": asks something, or is unclear, or anything else.
- "not_now": not now, later, busy, maybe another time (no specific time).
- "no": not interested, already covered, remove me, don't contact me.
- "wrong_number": says it's the wrong person or number.
Never invent a time when none is named. "at" is null unless kind is "time".`

const KINDS: ReplyKind[] = ['interested', 'time', 'question', 'not_now', 'no', 'wrong_number']

// Read the classifier's answer. Bad JSON or an unknown kind → null.
export function readAi(text: string, tz: string, now: Date): { kind: ReplyKind; at: string | null } | null {
  const m = /\{[\s\S]*\}/.exec(text || '')
  if (!m) return null
  let j: any
  try { j = JSON.parse(m[0]) } catch { return null }
  const kind = String(j?.kind || '') as ReplyKind
  if (!KINDS.includes(kind)) return null
  if (kind !== 'time') return { kind, at: null }
  const at = j?.at ? localToUtc(String(j.at), tz) : null
  // A time we can't read, or one already gone: they still want a call.
  if (!at || new Date(at).getTime() <= now.getTime()) return { kind: 'interested', at: null }
  return { kind, at }
}

export async function sortReply(body: string, o: { tz: string; now?: Date; ai?: Ai | null; optOutType?: string | null }): Promise<Sorted> {
  const now = o.now ?? new Date()
  const k = keywordSort(body, o.optOutType)
  if ('kind' in k) return { kind: k.kind, at: null, method: 'keyword' }
  if (o.ai) {
    try {
      const got = readAi(await o.ai(CLASSIFIER_SYSTEM, `Local now: ${localNow(now, o.tz)} (${o.tz}).\nReply: """${clean(body).slice(0, 600)}"""`), o.tz, now)
      if (got) return { ...got, method: 'ai' }
    } catch (e) {
      return { kind: k.time ? 'interested' : 'question', at: null, method: 'fallback', note: `classifier: ${String((e as Error)?.message || e).slice(0, 120)}` }
    }
  }
  return { kind: k.time ? 'interested' : 'question', at: null, method: 'fallback', note: o.ai ? 'classifier answer unreadable' : 'no classifier' }
}

// The edge functions' Claude call (fetch, so tests can pass a fake). Small model, low effort, 8 s cap.
// Haiku 5.5 thinks by default and that counts toward max_tokens: a cap sized for the answer alone comes back empty.
export function claudeAi(key: string, f: typeof fetch, model = 'claude-haiku-5-5'): Ai | null {
  if (!key) return null
  return async (system, user) => {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 8000)
    try {
      const r = await f('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: 1024, output_config: { effort: 'low' }, system, messages: [{ role: 'user', content: user }] }),
      })
      if (!r.ok) throw new Error(`claude ${r.status}`)
      const j: any = await r.json()
      return String(j?.content?.find((c: any) => c.type === 'text')?.text ?? '')
    } finally { clearTimeout(t) }
  }
}
