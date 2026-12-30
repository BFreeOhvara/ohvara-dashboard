// P1259: goes in front of every function on the test copy, before any of its own code loads. The function may talk to the copy's own
// database, files and functions, and to nobody else. Every other request stops here: it's written in copy.caught, where tests read it, and
// the function gets the kind of answer it would have got. So a text, call, charge, email or phone alert can't leave, even if someone
// put a real key on the copy by mistake. scripts/copy/functions.mjs puts this file in place; live never has it.
// deno-lint-ignore-file no-explicit-any
import http from 'node:http'
import http2 from 'node:http2'

const FN = '__FN__'
const BASE = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, OWN = new URL(BASE).host
const out = globalThis.fetch.bind(globalThis), Socket = globalThis.WebSocket
const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n / 2)), b => b.toString(16).padStart(2, '0')).join('')
const AI = !!Deno.env.get('ANTHROPIC_API_KEY')   // only if Brayden puts one here

// Made-up values where live has keys, so a function goes down its real path instead of stopping at "not set up".
const sid = (p: string) => p + '0'.repeat(32), fake = 'not-a-real-key', from = '+15125550100'
const STAND_IN: Record<string, string> = {
  RESEND_API_KEY: fake, INVITE_FROM_EMAIL: 'Ohvara copy <copy@example.com>', STRIPE_SECRET_KEY: `sk_test_${fake}`, STRIPE_PUBLISHABLE_KEY: `pk_test_${fake}`, STRIPE_WEBHOOK_SECRET: `whsec_${fake}`,
  TWILIO_ACCOUNT_SID: sid('AC'), TWILIO_AUTH_TOKEN: fake, TWILIO_API_KEY_SID: sid('SK'), TWILIO_API_KEY_SECRET: fake, TWILIO_PHONE_NUMBER: from, TWILIO_TWIML_APP_SID: sid('AP'), TWILIO_MESSAGING_SERVICE_SID: sid('MG'), TWILIO_VERIFY_SERVICE_SID: sid('VA'),
  CALLER_ID_TWILIO_ACCOUNT_SID: sid('AC'), CALLER_ID_TWILIO_AUTH_TOKEN: fake, CALLER_ID_TWILIO_API_KEY_SID: sid('SK'), CALLER_ID_TWILIO_API_KEY_SECRET: fake, CALLER_ID_TWILIO_FROM_NUMBER: from,
  RETELL_API_KEY: fake, AI_WEBHOOK_SECRET: fake, AI_FROM_NUMBER: from, GOOGLE_MAPS_API_KEY: fake, TURNSTILE_SECRET: fake, META_SYSTEM_TOKEN: fake, FORM_IP_SALT: 'copy', SECRETS_ENCRYPTION_KEY: '0'.repeat(64),
}
const get = Deno.env.get.bind(Deno.env)
Object.defineProperty(Deno.env, 'get', { configurable: true, value: (k: string) => get(k) ?? STAND_IN[k] })

const fields = (s: string): Record<string, any> => { try { return JSON.parse(s) } catch { try { return Object.fromEntries(new URLSearchParams(s)) } catch { return {} } } }
const list = (v: any) => [v].flat().filter(Boolean).map((x: any) => typeof x === 'object' ? x.email ?? JSON.stringify(x) : String(x)).join(', ')
// P1279: asked about one number, it's ours and talks by itself when it's one nobody has (512-555-01xx).
const ours = (u: URL) => { const n = u.searchParams.get('PhoneNumber') ?? ''; return /^\+151255501\d\d$/.test(n) ? [{ phone_number: n, voice_url: 'https://copy.example.com/echo' }] : [] }
type Held = { kind: string; to?: string; said?: string; status?: number; answer: any }

function hold(u: URL, method: string, b: Record<string, any>): Held {
  const h = u.host, p = u.pathname, last = p.split('/').pop()!.replace('.json', '')
  if (h === 'api.resend.com') return { kind: 'email', to: list(b.to), said: [b.subject, b.text ?? String(b.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')].filter(Boolean).join('\n'), answer: { id: crypto.randomUUID() } }
  if (h.endsWith('twilio.com')) {
    if (method === 'GET') return { kind: 'phone company', said: `GET ${p}`, answer: { messages: [], calls: [], recordings: [], incoming_phone_numbers: ours(u), available_phone_numbers: [{ phone_number: '+15125550123', friendly_name: '(512) 555-0123', region: 'TX', capabilities: { voice: true, SMS: true, MMS: true } }], results: [], services: [], phone_number_prices: [], sid: last, status: 'completed' } }
    const kind = /Messages/.test(p) ? 'text' : /Calls/.test(p) ? 'call' : /Verif/.test(p) ? 'text' : 'phone company'
    return { kind, to: b.To, said: b.Body ?? `${method} ${p}`, status: 201, answer: { sid: ({ text: 'SM', call: 'CA' } as any)[kind] ? ({ text: 'SM', call: 'CA' } as any)[kind] + hex(32) : 'PN' + hex(32), status: /VerificationCheck/.test(p) ? (b.Code === '000000' ? 'approved' : 'pending') : /Verif/.test(p) ? 'pending' : 'queued', to: b.To, from: b.From ?? from, body: b.Body, phone_number: b.PhoneNumber, error_code: null } }
  }
  if (h === 'api.stripe.com') {
    // P1272: a made-up customer whose id starts with cus_down can't be reached; one that starts with cus_card has one card saved and one plan running.
    const who = String(b.customer ?? u.searchParams.get('customer') ?? /cus_[a-z0-9]+/i.exec(p)?.[0] ?? ''), said = `${method} ${p}`, card = { id: 'pm_copycard', object: 'payment_method', type: 'card', customer: who, card: { brand: 'visa', last4: '4242' } }
    if (who.startsWith('cus_down')) return { kind: 'charge', to: who, said, status: 503, answer: { error: { type: 'api_error', message: 'The copy made Stripe answer like it was down' } } }
    if (who.startsWith('cus_card') && method === 'GET') {
      if (/\/payment_methods$/.test(p)) return { kind: 'charge', to: who, said, answer: { object: 'list', data: [card], has_more: false } }
      if (/\/subscriptions$/.test(p)) return { kind: 'charge', to: who, said, answer: { object: 'list', data: [{ id: 'sub_copyplan', object: 'subscription', status: 'active', customer: who }], has_more: false } }
      if (p === `/v1/customers/${who}`) return { kind: 'charge', to: who, said, answer: { id: who, object: 'customer', invoice_settings: { default_payment_method: card } } }
    }
    const [what, id] = p.replace('/v1/', '').replace('checkout/', '').split('/'), made = /_/.test(id ?? '') ? id : `${({ customers: 'cus', payment_intents: 'pi', setup_intents: 'seti', subscriptions: 'sub', invoices: 'in', prices: 'price', products: 'prod', transfers: 'tr', accounts: 'acct', sessions: 'cs', refunds: 're', payment_methods: 'pm' } as any)[what] ?? 'obj'}_copy${hex(16)}`
    return { kind: 'charge', to: who || undefined, said: `${said}${b.amount ? ` $${(+b.amount / 100).toFixed(2)}` : ''}`, answer: { ...b, id: made, object: what?.replace(/s$/, ''), livemode: false, status: 'succeeded', url: 'https://copy.example.com/pay', client_secret: `${made}_secret_copy`, data: [], has_more: false, available: [{ amount: 100000, currency: 'usd' }], pending: [{ amount: 0, currency: 'usd' }] } }
  }
  if (h === 'api.retellai.com') return { kind: /create-(phone|web)-call/.test(p) ? 'call' : 'other', to: b.to_number, said: `${method} ${p}`, answer: method === 'GET' ? [] : { call_id: `call_${hex(24)}`, call_status: 'registered', access_token: 'copy', llm_id: 'llm_copy', agent_id: 'agent_copy' } }
  if (h === 'api.anthropic.com') return { kind: 'AI', said: `${method} ${p}`, status: 401, answer: { type: 'error', error: { type: 'authentication_error', message: 'No AI key on the test copy' } } }
  if (h === 'challenges.cloudflare.com') return { kind: 'other', said: 'Are you a person check', answer: { success: true } }
  if (/fcm\.googleapis|push\.apple/.test(h)) return { kind: 'phone alert', to: last, said: b.message?.notification?.body ?? b.aps?.alert?.body, answer: { name: 'copy' } }
  if (/discord(app)?\.com$|whatsapp|facebook\.com$/.test(h)) return { kind: 'post', to: h, said: b.content ?? b.text?.body, answer: { id: hex(16), data: [] } }
  return { kind: 'other', to: h, said: `${method} ${p}`, answer: { id: hex(16), status: 'ok', results: [], data: [] } }
}

globalThis.fetch = async (input: any, init?: any) => {
  const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
  if (u.host === OWN || u.protocol === 'data:' || u.protocol === 'blob:' || (AI && u.host === 'api.anthropic.com')) return out(input, init)
  const r = new Request(input, init), text = r.body ? await r.text() : '', b = fields(text), c = hold(u, r.method, b)
  const row = { kind: c.kind, sent_by: FN, to_whom: c.to ?? null, said: c.said?.slice(0, 4000) ?? null, method: r.method, url: u.origin + u.pathname, body: Object.keys(b).length ? b : null, answered: c.answer }
  const saved = await out(`${BASE}/rest/v1/caught`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Content-Profile': 'copy', Prefer: 'return=minimal' }, body: JSON.stringify(row) })
  if (!saved.ok) throw new Error(`The copy caught this (it didn't leave) but couldn't write it down: ${saved.status} ${await saved.text()}`)   // loud, so a test never passes on it
  return new Response(JSON.stringify(c.answer), { status: c.status ?? 200, headers: { 'Content-Type': 'application/json' } })
}
// Everything that doesn't use fetch is stopped, not answered: other sockets, and Node's http, https, http2, net and tls, which is what older
// packages use. Tried from inside a real function on the copy, each of these ways, on Dec 25.
const no = () => new Error('The test copy never opens a line to the outside. Use fetch, so it can be caught')
const stop = (o: any, k: string, f: any) => { try { o[k] = f } catch { try { Object.defineProperty(o, k, { configurable: true, writable: true, value: f }) } catch { /* Supabase doesn't let this one be changed */ } } }
stop(globalThis, 'WebSocket', new Proxy(Socket, { construct: (T, [u, ...rest]) => { if (new URL(u).host !== OWN) throw no(); return new T(u, ...rest) } }))
for (const k of ['connect', 'connectTls', 'connectQuic', 'startTls']) stop(Deno, k, async () => { throw no() })
for (const k of ['end', 'write', 'flushHeaders']) stop(http.ClientRequest?.prototype ?? {}, k, function (this: any) { queueMicrotask(() => this.emit('error', no())); return this })
stop(http2, 'connect', () => { throw no() })
