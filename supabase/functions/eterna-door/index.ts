// eterna-door — P1237. Where the Eterna Watcher (a Grok Bot) drops what it read in the Eterna portal. It can only drop off.
//
// Deployed with verify_jwt OFF (the bot has no login; its own key is checked in core.js against its hash):
//   supabase functions deploy eterna-door --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
//   POST, Authorization: Bearer edoor_...
//     { type: 'contracting' | 'onboarding' | 'calls' | 'policies', run, total?, rows: [{ Eterna's own column names }] }  (or csv: the export's text)
//     { type: 'stopped', why: 'signed_out' | 'page_changed' | 'other' }
//     { type: 'documents', rows: [{ title, updated, kind?, link?, text? }] }   the list first, then the words of the ones it asks for, one at a time (P1229)
//     { type: 'questions' }   what Ohvara wants to know, and whether somebody asked for the newest numbers (P1229)
//     { type: 'answer', id, found, answer, words, page, link, updated, leaders }   one answer with its page (P1229)
//     { type: 'rates', day, total, rows: [{ carrier, product, type, level, pct }] }   the comp grid, only what changed (P1229)
//     { type: 'payments' }   whose payments to read, and how far back (P1284)
//     { type: 'slips', run, agent, range, total, part?, parts?, rows }   one person's Transactions page (P1284)
//     { type: 'balances', run, rows }   the Agent Balances list, once (P1284)
//     { type: 'ideas', rows: [{ title, saw, where?, why?, fix? }] }
//   POST from the portal, signed in as an admin: { action: 'refresh', team }  wakes the bot through its routine's webhook.
import { createClient } from 'npm:@supabase/supabase-js'
import { handle } from './core.js'
import { overLimit } from '../_shared/rateHit.ts'
import { wake } from '../_shared/wake1229.ts'
import { NO_USAGE, addUsage, micros } from '../_shared/athenaRun1224.js'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const SITES = [/^https:\/\/portal\.ohvara\.com$/, /^https:\/\/ohvara-dashboard[\w-]*\.vercel\.app$/, /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/]

const deps = {
  rpc: async (fn: string, args: Record<string, unknown>) => { const { data, error } = await db.rpc(fn, args); if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data },
  over: (bucket: string, key: string | null, max: number, seconds: number) => overLimit(db, bucket, key, max, seconds),
  admin: async (jwt: string) => {
    const { data: { user } } = await db.auth.getUser(jwt)
    if (!user) return false
    const { data } = await db.from('profiles').select('role, is_active').eq('id', user.id).maybeSingle()
    return data?.role === 'admin' && data?.is_active !== false
  },
  ask: async (body: { model: string }) => {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(110000), headers: { 'content-type': 'application/json', 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY') ?? '', 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) })
    if (!r.ok) throw Object.assign(new Error('ai'), { code: `ai ${r.status}` })
    const j = await r.json(); const text = j.stop_reason === 'end_turn' ? (j.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('') : ''
    return { text, micros: micros(addUsage(NO_USAGE, j.usage), body.model) }
  },
  wake,
}

Deno.serve(async req => {
  const origin = req.headers.get('origin')
  const headers = { 'Access-Control-Allow-Origin': origin && SITES.some(s => s.test(origin)) ? origin : 'https://portal.ohvara.com', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store', Vary: 'Origin', 'Content-Type': 'application/json' }
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers })
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null
    const r = await handle(deps, { auth: req.headers.get('authorization'), raw: await req.text(), ip })
    return new Response(JSON.stringify(r.body), { status: r.status, headers })
  } catch (err) {
    // The kind of error only: never a name or anything that was sent.
    console.error('[eterna-door]', (err as { code?: string })?.code ?? 'error')
    return new Response(JSON.stringify({ error: 'Ohvara couldn’t save that. Try once more in 10 minutes.' }), { status: 500, headers })
  }
})
