// recruit-path — P1234. My Path: the recruit's own page (portal.ohvara.com/path), its emails, and "Send their page" for leaders.
//
// Deployed with verify_jwt OFF (the recruit has no login; the link is the key, and leaders are checked below):
//   supabase functions deploy recruit-path --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
// What each action does: core.js. Email: Resend (RESEND_API_KEY, INVITE_FROM_EMAIL's address, sent as "Saint Imperial Group").
// PUBLIC_APP_URL (optional): where the links point (default https://portal.ohvara.com). P1300: one address in every email. saintimperialgroup.com/path still hands old links over.
import { createClient } from 'npm:@supabase/supabase-js'
import { handle, makeAccount, originOk } from './core.js'
import { overLimit } from '../_shared/rateHit.ts'
import { passwordSession } from '../_shared/signedIn.ts'
import { isCron } from '../_shared/cronAuth.ts'
import { lookOnly } from '../_shared/ghost.ts'

const URL_ = Deno.env.get('SUPABASE_URL')!
const service = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const RESEND = Deno.env.get('RESEND_API_KEY')
const RAW = Deno.env.get('INVITE_FROM_EMAIL') ?? ''
const ADDR = (/<([^>]+)>/.exec(RAW)?.[1] ?? RAW).trim()
const FILES = service.storage.from('recruit-files')

// deno-lint-ignore no-explicit-any
const rpcOf = (db: any) => async (fn: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await db.rpc(fn, args)
  if (error) { const shown = error.code === 'P0001' || error.code === '42501'; throw Object.assign(new Error(shown ? error.message : 'That didn’t save. Try again.'), { code: error.hint || undefined, shown, raw: `${fn}: ${error.message}` }) }
  return data
}

Deno.serve(lookOnly(async req => {
  const origin = req.headers.get('origin')
  const headers = { 'Access-Control-Allow-Origin': origin && originOk(origin) ? origin : 'https://portal.ohvara.com', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store', Vary: 'Origin' }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  // deno-lint-ignore no-explicit-any
  let body: any
  const code = new URL(req.url).searchParams.get('stop')   // an email app's own unsubscribe button posts a form, not JSON
  if (code) body = { action: 'stop', code }
  else { try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) } }
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null
  try {
    const r = await handle({
      admin: rpcOf(service),
      user: async () => {
        const auth = req.headers.get('Authorization') ?? ''
        const db = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
        const jwt = auth.replace(/^Bearer\s+/i, ''), { data: { user } } = await db.auth.getUser(jwt)
        return user ? { id: user.id, rpc: rpcOf(db), session: passwordSession(jwt, body.here) } : null
      },
      // deno-lint-ignore no-explicit-any
      send: RESEND && ADDR ? async (m: any) => {
        const x = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: `${m.from} <${ADDR}>`, to: [m.to], subject: m.subject, html: m.html, text: m.text, headers: m.headers, ...(m.reply ? { reply_to: m.reply } : null) }) })
        if (!x.ok) console.error('[recruit-path] resend', x.status)
        return x.ok
      } : null,
      account: {
        create: (email: string) => makeAccount(service, email),
        email: async (id: string) => { const { data, error } = await service.auth.admin.getUserById(id); if (error) throw error; return (data.user.email ?? '').toLowerCase() },
        setEmail: async (id: string, email: string) => { const { error } = await service.auth.admin.updateUserById(id, { email, email_confirm: true }); if (error) throw error },
        // Soft, like delete-account: nobody can sign in with it again and the email is free for a new one.
        remove: async (id: string) => { const { error } = await service.auth.admin.deleteUser(id, true); if (error) throw error },
        // a one-time code for this email only; the browser trades it for the sign-in (auth.verifyOtp). No email goes out.
        code: async (email: string) => { const { data, error } = await service.auth.admin.generateLink({ type: 'magiclink', email }); if (error) throw error; return data.properties.hashed_token },
      },
      upload: async (path: string) => { const { data, error } = await FILES.createSignedUploadUrl(path); if (error) throw error; return { path, token: data.token, url: data.signedUrl } },
      removeFiles: async (paths: string[], bucket = 'recruit-files') => { for (let i = 0; i < paths.length; i += 100) { const { error } = await service.storage.from(bucket).remove(paths.slice(i, i + 100)); if (error) throw error } },
      // P1239: the forms bot's own webhook. The address was checked when an admin saved it.
      wake: async ({ url, key }: { url: string; key: string }) => (await fetch(url, { method: 'POST', redirect: 'error', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: '{"event":"form_ready"}', signal: AbortSignal.timeout(8000) })).ok,
      sign: async (path: string) => { const { data, error } = await FILES.createSignedUrl(path, 120, { download: true }); if (error) throw error; return data.signedUrl },
      over: (bucket: string, key: string | null, max: number, seconds: number) => overLimit(service, bucket, key, max, seconds),
      isCron: () => isCron(req, service),
      site: (Deno.env.get('PUBLIC_APP_URL') || 'https://portal.ohvara.com').replace(/\/$/, ''), fn: `${URL_}/functions/v1/recruit-path`,
      log: (m: string) => console.error('[recruit-path]', m),
    }, body, ip)
    return json(r.body, r.status)
  } catch (e) {
    // Error text only: never a name, an email or a link.
    // deno-lint-ignore no-explicit-any
    const x = e as any
    if (!x?.shown) console.error('[recruit-path]', x?.raw || x?.message || String(e))
    return json({ error: x?.shown ? x.message : 'That didn’t work. Try again in a minute.', code: x?.code }, 400)
  }
}, b => ['look', 'form_pic', 'leader_file', 'agent_look', 'file', 'back_file'].includes(b?.action)))
