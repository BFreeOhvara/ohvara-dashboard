// P1139 — verify an agent's cell with Twilio Verify, by text only (Brayden, Dec 9: no "Call me instead" backup; about 5¢ a text).
// Twilio holds and checks the code; the database keeps only the number waiting for it and the send times
// (migration 317 cell_verify_*). No Deno APIs here, so it runs under node --test with a fake store and a fake Twilio.

export type VerifyStore = {
  rpc(fn: string, args: Record<string, unknown>): Promise<any>
}
// POST to https://verify.twilio.com/v2/Services/{service}{path}
export type VerifyApi = (path: string, params: Record<string, string>) => Promise<{ status: number; data: any }>

export const WORDS: Record<string, string> = {
  bad_phone: 'Enter a 10-digit US cell number.',
  not_agent: 'Only agents add a cell here.',
  demo: 'This is a sample account. No texts are sent.',
  taken: 'That number is already on another Ohvara account.',
  too_many: 'Too many codes. Try again in an hour.',
  busy: 'We can’t send codes right now. Try again in a few minutes.',
  landline: 'That number can’t get texts. Use your cell number.',
  send_failed: 'We couldn’t send the code. Check the number and try again.',
  no_code: 'Ask for a code first.',
  expired: 'That code ran out. Send a new one.',
  wrong_code: 'That code isn’t right. Check it and try again.',
  too_many_tries: 'Too many tries. Send a new code.',
  bad_code: 'Enter the 6-digit code.',
  check_failed: 'We couldn’t check the code. Try again.',
}
export class Refusal extends Error {
  status: number
  code: string
  constructor(code: string, status = 409) { super(WORDS[code] || 'That didn’t work. Try again.'); this.status = status; this.code = code }
}

export const MAX_TRIES = 5

export async function verifyAction(store: VerifyStore, api: VerifyApi, me: string, body: any) {
  const action = body?.action
  if (action === 'send') {
    // Text only: any channel a caller sends is ignored (no voice codes).
    const channel = 'sms'
    const b = await store.rpc('cell_verify_begin', { p_agent: me, p_phone: String(body?.phone ?? '') })
    if (!b?.ok) throw new Refusal(b?.reason || 'send_failed', b?.reason === 'too_many' || b?.reason === 'busy' ? 429 : b?.reason === 'bad_phone' ? 400 : 409)
    const res = await api('/Verifications', { To: b.phone, Channel: channel }).catch(() => ({ status: 599, data: {} }))
    if (res.status >= 400) {
      await store.rpc('cell_verify_unsend', { p_agent: me }).catch(() => null)
      // 60205: SMS isn't supported on a landline. 60200: not a valid number. 60203: Twilio's own send limit.
      const tc = Number(res.data?.code)
      if (tc === 60205) throw new Refusal('landline', 409)
      if (tc === 60200 || tc === 21211 || tc === 21614) throw new Refusal('bad_phone', 400)
      if (tc === 60203 || res.status === 429) throw new Refusal('too_many', 429)
      throw new Refusal('send_failed', 502)
    }
    return { ok: true, phone: b.phone, channel }
  }

  if (action === 'check') {
    const code = String(body?.code ?? '').replace(/\D/g, '')
    if (!/^\d{4,10}$/.test(code)) throw new Refusal('bad_code', 400)
    const p = await store.rpc('cell_verify_pending', { p_agent: me })
    if (!p?.phone) throw new Refusal('no_code')
    if (!p.live) throw new Refusal('expired')
    if ((p.tries ?? 0) >= MAX_TRIES) throw new Refusal('too_many_tries', 429)
    const res = await api('/VerificationCheck', { To: p.phone, Code: code }).catch(() => ({ status: 599, data: {} }))
    // 404: Twilio has no open code for that number (ran out, used, or too many tries there).
    if (res.status === 404 || Number(res.data?.code) === 20404) throw new Refusal('expired')
    if (res.status === 429 || Number(res.data?.code) === 60202) throw new Refusal('too_many_tries', 429)
    if (res.status >= 400) throw new Refusal('check_failed', 502)
    if (res.data?.status !== 'approved') {
      const tries = await store.rpc('cell_verify_wrong', { p_agent: me })
      const left = Math.max(0, MAX_TRIES - Number(tries || 0))
      if (left === 0) throw new Refusal('too_many_tries', 429)
      const r = new Refusal('wrong_code', 409)
      ;(r as any).tries_left = left
      throw r
    }
    const d = await store.rpc('cell_verify_done', { p_agent: me, p_phone: p.phone })
    if (!d?.ok) throw new Refusal(d?.reason || 'no_code')
    return { ok: true, phone: d.phone }
  }
  throw new Refusal('unknown', 400)
}
