// payment-intake's AI reader for unclear notices: one Claude call (fetch is passed in, so tests can fake it).
// Haiku 5.5 thinks by default: thinking counts toward max_tokens and comes back as its own block before the text,
// so leave room for it and pick the text block by type, never content[0]. Tests: aiRead.test.ts.
import type { AiRead } from './core.ts'

const PROMPT = `You read one email an insurance agent forwarded from a life insurance carrier. Reply with JSON only:
{"category": one of "failed" (a premium payment failed or was not received), "returned" (bank returned/NSF), "grace" (policy is in its grace period), "pending_lapse" (will lapse/terminate soon), "lapsed" (has lapsed/terminated), "login" (says to log in to view a notice, no details), "paid" (payment received), "ignore" (not about a specific policy: marketing, newsletter, commissions, a test), "other" (about a policy, but none of these),
 "policy_number": string or null, "client_name": the insured's name or null, "due_date": "YYYY-MM-DD" or null, "amount": "12.34" or null}`

export function aiRead(key: string | undefined, f: typeof fetch): AiRead | undefined {
  if (!key) return undefined
  return async (subject, text) => {
    const r = await f('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-haiku-5-5', max_tokens: 2048, output_config: { effort: 'low' }, system: PROMPT,
        messages: [{ role: 'user', content: `Subject: ${subject}\n\n${text}` }],
      }),
      signal: AbortSignal.timeout(15000),
    })
    if (!r.ok) return null
    const out: { content?: { type: string; text?: string }[] } = await r.json()
    const t = out?.content?.find(c => c.type === 'text')?.text ?? ''
    const j = t.match(/\{[\s\S]*\}/)
    return j ? JSON.parse(j[0]) : null
  }
}
