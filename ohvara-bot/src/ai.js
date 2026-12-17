// Dec 17 — read a WhatsApp post with Claude (agents don't follow one format), with the simple rules in parse.js as
// the backup. Only the amount, its basis, the carrier and the draft date come back: never a client name or note.
// Needs ANTHROPIC_API_KEY in the environment; without it (or if the call fails) the rules read the post.
import Anthropic from '@anthropic-ai/sdk'
import { readPostRules, carrierName, draftOf, NOT_APPROVED } from './parse.js'

const MODEL = () => (process.env.DEAL_AI_MODEL || 'claude-haiku-5-5').trim()
export const aiOn = () => !!(process.env.ANTHROPIC_API_KEY || '').trim()
let client = null
const anthropic = () => (client ||= new Anthropic({ timeout: 20000, maxRetries: 2 }))

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['kind', 'deals'],
  properties: {
    kind: { type: 'string', enum: ['approved_deal', 'not_approved', 'not_a_deal'] },
    deals: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['amount', 'basis', 'carrier', 'draft'],
        properties: {
          amount: { type: 'number', description: 'The dollar amount as written (for a list with a Total line: the total)' },
          basis: { type: 'string', enum: ['annual', 'monthly'] },
          carrier: { type: 'string', description: 'Insurance carrier, full name, or "" if none' },
          draft: { type: 'string', description: '"IMM", a date as M/D or M/D/YYYY, or "" if the post gives neither' },
        },
      },
    },
  },
}

const SYSTEM = `You read posts from an insurance sales team's WhatsApp group. Agents post sold life insurance deals in no fixed format. Return only the deal facts; never names, ages, notes or anything about the client.

kind:
- "approved_deal": the post announces one or more APPROVED sold policies.
- "not_approved": it mentions a policy that is not approved yet: underwriting, UW, pending, "if approved", submitted. These are ignored completely.
- "not_a_deal": anything else (chatter, questions, goals, recaps of someone's week or month, leaderboard talk, jokes).

For each approved deal:
- amount + basis: a dollar amount is the annual premium (basis "annual") unless the post says "mo", "/mo", "monthly", "a month" or "per month" (basis "monthly"). A list of monthly premiums with a "Total" line is ONE deal: amount = the total, basis "monthly".
- carrier: full carrier name. Common shorthand: trans / TA = Transamerica, Moo / MOO / MoO = Mutual of Omaha, AmAm = American Amicable, CICA, Ethos, Americo, Aetna, Corebridge (AIG), Foresters, RNA = Royal Neighbors of America, Gerber, Liberty Bankers, F&G, SBLI. Words like WL (whole life), term, FE, eft, Inbound, lay down are product or lead notes, not carriers.
- draft: "IMM" if it says IMM / immediate / drafts today; else the draft date exactly as M/D (or M/D/YYYY if a year is written); else "".

Examples:
"$1176 trans WL / 1/3 / Inbound lay down" -> approved_deal, 1176 annual, Transamerica, "1/3"
"$1,074 / Ethos eft imm" -> approved_deal, 1074 annual, Ethos, "IMM"
"$2,283.36 / Trans term underwriting / Imm if approved" -> not_approved, no deals`

// Claude's reading of one post, or null if it couldn't be read (refusal, cut off, bad JSON).
export async function aiRead(text) {
  const r = await anthropic().messages.create({
    model: MODEL(),
    max_tokens: 2000,
    system: SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: `Post:\n${String(text).slice(0, 2000)}` }],
  })
  if (r.stop_reason !== 'end_turn') return null
  const block = r.content.find(b => b.type === 'text')
  if (!block) return null
  try { return JSON.parse(block.text) } catch { return null }
}

// One post → { status: 'approved' | 'not_approved' | 'none', deals: [{ ap, carrier, draft }], by: 'ai' | 'rules' }.
// draft: 'YYYY-MM-DD', or null when the post gave no date and no IMM (a leader confirms it).
export async function readPost(text, opts = {}) {
  const rules = { ...readPostRules(text, opts), by: 'rules' }
  // the hard rule, whatever the AI says: a post that says it isn't approved is never counted
  if (rules.status === 'not_approved' || NOT_APPROVED.test(text)) return { status: 'not_approved', deals: [], by: 'rules' }
  if (!aiOn() || !/\d/.test(text)) return rules                      // no amount at all: can't be a deal
  let ai
  try { ai = await (opts.aiRead || aiRead)(text) } catch (e) { opts.onError?.(e); return rules }
  if (!ai || !Array.isArray(ai.deals)) return rules
  if (ai.kind === 'not_approved') return { status: 'not_approved', deals: [], by: 'ai' }
  if (ai.kind !== 'approved_deal') return { status: 'none', deals: [], by: 'ai' }
  const postDraft = draftOf(text, opts.postedAt ?? Date.now())
  const deals = ai.deals.slice(0, 10).map(d => {
    const v = Number(d.amount)
    const ap = Math.round((d.basis === 'monthly' ? v * 12 : v) * 100) / 100
    const draft = draftOf(d.draft, opts.postedAt ?? Date.now()) || (ai.deals.length === 1 ? postDraft : null)
    return { ap, carrier: carrierName(d.carrier) || (ai.deals.length === 1 ? rules.deals[0]?.carrier ?? null : null), draft }
  }).filter(d => Number.isFinite(d.ap) && d.ap >= 50 && d.ap < 1000000)
  if (!deals.length) return { status: 'none', deals: [], by: 'ai' }
  return { status: 'approved', deals, by: 'ai' }
}

