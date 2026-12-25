// robot-inbox — P1248. The robot tester's mailbox: emails sent to robot.*@notices.ohvara.com, and nobody else's. Rules: core.ts.
// Server only: the service role key is the only thing that opens it. No CORS on purpose, so no web page can use it.
// Deploy with --no-verify-jwt: the new secret keys aren't JWTs, so the gate in front would refuse them; core.ts checks every request.
//   npx.cmd supabase functions deploy robot-inbox --no-verify-jwt --project-ref jjextitmbptoaolacocs
// Uses RESEND_API_KEY (already set). Reads the same Resend list payment-intake does, and never changes it.
import { handle, serverKeys, type Api } from './core.ts'

const RESEND = Deno.env.get('RESEND_API_KEY')
const api: Api = async path => {
  const r = await fetch(`https://api.resend.com${path}`, { headers: { authorization: `Bearer ${RESEND}` }, signal: AbortSignal.timeout(15000) })
  let j = {}
  try { j = await r.json() } catch { /* empty */ }
  return { ok: r.ok, status: r.status, json: j }
}

const KEYS = serverKeys(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), Deno.env.get('SUPABASE_SECRET_KEYS'))

Deno.serve(async req => {
  try { return await handle(req, KEYS, RESEND ? api : null) }
  catch { return new Response(JSON.stringify({ error: 'Could not read the inbox' }), { status: 502, headers: { 'content-type': 'application/json' } }) }
})
