// Dec 17 — read a WhatsApp post with Claude (agents don't follow one format), with the simple rules in parse.js as
// the backup. Only the amount, its basis, the carrier (and the word used for it) and the draft date come back: never a
// client name or note. P1222: it reads carriers like a person would (slang, typos, stretched letters); a carrier it
// names must rest on a word that is really in the post, else the leaders are asked.
// Needs ANTHROPIC_API_KEY in the environment; without it (or if the call fails) the rules read the post.
import Anthropic from '@anthropic-ai/sdk'
import { readPostRules, draftOf, NOT_APPROVED } from './parse.js'
import { findCarrier, aliasKey, everyday, emojiWords, whichFidelity, INSTA, FIDELITY_LIFE } from './carriers.js'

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
        type: 'object', additionalProperties: false, required: ['amount', 'basis', 'carrier_text', 'carrier', 'draft'],
        properties: {
          amount: { type: 'number', description: 'The dollar amount as written (for a list with a Total line: the total)' },
          basis: { type: 'string', enum: ['annual', 'monthly'] },
          carrier_text: { type: 'string', description: 'The word(s) in the post that name the carrier, copied exactly, or "" if none' },
          carrier: { type: 'string', description: 'Full name of the insurance carrier that word means, or "" if none or not clear' },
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
- carrier_text: the word (or few words) in the post that names the insurance carrier, copied exactly as typed, even if you don't recognise it. Only that word: never a person's name, an amount, a date, a product or a lead note. "" if the post names no carrier.
- carrier: the full name of the US life insurance carrier that word means. Read it like a teammate would: nicknames, abbreviations, typos, stretched letters ("Ethosss"), lowercase, emoji. Common shorthand: trans / TA / transam = Transamerica; Moo / MOO / Omaha / Mutual / 🐮 = Mutual of Omaha; balt / balty / baltimore = Baltimore Life; AmAm = American Amicable; AIG / core = Corebridge; CVS / Accendo = Aetna; RNA / royal = Royal Neighbors of America; LBL = Liberty Bankers; F&G / FnG; LSW / NLG = National Life; LGA = Banner; hancock = John Hancock; UHL = United Home Life; insta / insta brain / insta🧠 / 🧠 by itself next to an amount / Fidelity Life = ${FIDELITY_LIFE} (but "insta lead", "off insta" or Instagram is where the lead came from, not a carrier); F&G = Fidelity & Guaranty, a different company; "Fidelity" alone could be either, so carrier is ""; also Americo, Ethos, CICA, Foresters, SBLI, Gerber, GTL, Lincoln, Protective, Senior Life. If the word could mean more than one carrier or you aren't sure, carrier is "" (keep carrier_text): a wrong carrier is worse than a blank one.
- An emoji can stand in for a word or part of one: 🧠 = brain, 🐮 = moo, "core🌉" = Corebridge. Read it as that word and copy it into carrier_text with the word it belongs to. An emoji that is only decoration (🔥 🎉 💰 🙏) names nothing.
- Not carriers: WL (whole life), term, FE, IUL, eft, Inbound, lay down, his / hers, and other product or lead notes.
- draft: "IMM" if it says IMM / immediate / drafts today; else the draft date exactly as M/D (or M/D/YYYY if a year is written); else "".

Examples:
"$3,534.24 / Baltyyy / 12/21" -> approved_deal, 3534.24 annual, carrier_text "Baltyyy", Baltimore Life, "12/21"
"$900 hers / Zephyrr / 1/4" -> approved_deal, 900 annual, carrier_text "Zephyrr", carrier "", "1/4"
"$1176 trans WL / 1/3 / Inbound lay down" -> approved_deal, 1176 annual, Transamerica, "1/3"
"$1,074 / Ethos eft imm" -> approved_deal, 1074 annual, Ethos, "IMM"
"$1192 insta🧠 WL / 1/1" -> approved_deal, 1192 annual, carrier_text "insta🧠", ${FIDELITY_LIFE}, "1/1"
"$840 Fidelity term / 1/5" -> approved_deal, 840 annual, carrier_text "Fidelity", carrier "", "1/5"
"$2,283.36 / Trans term underwriting / Imm if approved" -> not_approved, no deals`

// Claude's reading of one post, or null if it couldn't be read (refusal, cut off, bad JSON).
export async function aiRead(text, aliases = {}) {
  const taught = Object.values(aliases).slice(-100).map(a => `${JSON.stringify(a.raw)} = ${a.carrier}`).join('; ')
  const r = await anthropic().messages.create({
    model: MODEL(),
    max_tokens: 2000,
    system: taught ? `${SYSTEM}\n\nThis team's own words for carriers: ${taught}` : SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: `Post:\n${String(text).slice(0, 2000)}` }],
  })
  if (r.stop_reason !== 'end_turn') return null
  const block = r.content.find(b => b.type === 'text')
  if (!block) return null
  try { return JSON.parse(block.text) } catch { return null }
}

// Is this word really in the post? (case, spacing and punctuation don't matter; an emoji must be there as is)
const bare = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const inPost = (word, text) => (bare(word) ? bare(text).includes(bare(word)) : !!word && String(text).includes(word))

// The AI's carrier for one deal, checked → { carrier } or { carrier: null, raw? } (raw = the word nobody could read).
// Learned words and the known list decide first; the AI's own reading counts only when its word is in the post and it
// turned that word into a real name (an unknown word handed back as is, isn't a reading).
export function settleCarrier(d, text, { aliases, ruled, single } = {}) {
  const word = String(d.carrier_text || '').trim()
  // "insta" as a lead source ("insta lead") isn't a carrier, whatever the AI says
  if (/^insta$/i.test(bare(emojiWords(word))) && !INSTA.test(text)) return { carrier: ruled ? ruled.name : null }
  const real = word && word.length <= 40 && !/\d{3}/.test(word) && inPost(word, text) ? word : null
  const known = real && findCarrier(real, aliases)
  if (known) return { carrier: known.name }
  const said = String(d.carrier || '').trim()
  // "Fidelity" alone is two carriers: the AI never picks one. The rest of a one-deal post may say which ("Fidelity 🧠").
  const which = (real && whichFidelity(real, aliases)) || (!real && single && whichFidelity(text, aliases))
  if (which || (real && said && whichFidelity(said))) return ruled ? { carrier: ruled.name } : { carrier: null, raw: which || real }
  const saidKnown = said && findCarrier(said, aliases)
  if (real && said && (saidKnown || aliasKey(said) !== aliasKey(real))) return { carrier: saidKnown?.name || said.slice(0, 60) }
  if (ruled && (saidKnown?.name === ruled.name || !everyday(ruled.word))) return { carrier: ruled.name }
  return real ? { carrier: null, raw: real } : { carrier: null }
}

// One post → { status: 'approved' | 'not_approved' | 'none', deals: [{ ap, carrier, draft, raw? }], by: 'ai' | 'rules' }.
// opts.aliases: the words leaders have taught it (carriers.js).
// draft: 'YYYY-MM-DD', or null when the post gave no date and no IMM (a leader confirms it).
export async function readPost(text, opts = {}) {
  const rules = { ...readPostRules(text, opts), by: 'rules' }
  // the hard rule, whatever the AI says: a post that says it isn't approved is never counted
  if (rules.status === 'not_approved' || NOT_APPROVED.test(text)) return { status: 'not_approved', deals: [], by: 'rules' }
  if (!aiOn() || !/\d/.test(text)) return rules                      // no amount at all: can't be a deal
  let ai
  try { ai = await (opts.aiRead || aiRead)(text, opts.aliases) } catch (e) { opts.onError?.(e); return rules }
  if (!ai || !Array.isArray(ai.deals)) return rules
  if (ai.kind === 'not_approved') return { status: 'not_approved', deals: [], by: 'ai' }
  if (ai.kind !== 'approved_deal') return { status: 'none', deals: [], by: 'ai' }
  const postDraft = draftOf(text, opts.postedAt ?? Date.now())
  const ruled = ai.deals.length === 1 ? findCarrier(text, opts.aliases) : null
  const deals = ai.deals.slice(0, 10).map(d => {
    const v = Number(d.amount)
    const ap = Math.round((d.basis === 'monthly' ? v * 12 : v) * 100) / 100
    const draft = draftOf(d.draft, opts.postedAt ?? Date.now()) || (ai.deals.length === 1 ? postDraft : null)
    return { ap, draft, ...settleCarrier(d, text, { aliases: opts.aliases, ruled, single: ai.deals.length === 1 }) }
  }).filter(d => Number.isFinite(d.ap) && d.ap >= 50 && d.ap < 1000000)
  if (!deals.length) return { status: 'none', deals: [], by: 'ai' }
  return { status: 'approved', deals, by: 'ai' }
}

