// eterna-pay — P1243. Where Eterna's real pay lines come in, for agents who said yes. Its own key (epay_...), its own switch, and OFF until
// the owner turns it on (pay_real_set). It can only drop off: nothing here reads a line back.
//
// Deployed with verify_jwt OFF (the bot has no login; its key is checked in core.js against its hash):
//   supabase functions deploy eterna-pay --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
//   POST, Authorization: Bearer epay_...
//     { type: 'who' }                                                 → the names to read, and nobody else
//     { type: 'slips', run, agent, rows: [{ Eterna's own columns }] }  one agent's Transactions
//     { type: 'balances', run, rows: [{ ... }] }                      Agent Balances
//     { type: 'stopped', why: 'signed_out' | 'page_changed' | 'other' }
import { createClient } from 'npm:@supabase/supabase-js'
import { handle } from './core.js'
import { overLimit } from '../_shared/rateHit.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const deps = {
  rpc: async (fn: string, args: Record<string, unknown>) => { const { data, error } = await db.rpc(fn, args); if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data },
  over: (bucket: string, key: string | null, max: number, seconds: number) => overLimit(db, bucket, key, max, seconds),
}
const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' }

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers })
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null
    const r = await handle(deps, { auth: req.headers.get('authorization'), raw: await req.text(), ip })
    return new Response(JSON.stringify(r.body), { status: r.status, headers })
  } catch (err) {
    // The kind of error only: never a name, an amount or anything that was sent.
    console.error('[eterna-pay]', (err as { code?: string })?.code ?? 'error')
    return new Response(JSON.stringify({ error: 'Ohvara couldn’t save that. Try once more in 10 minutes.' }), { status: 500, headers })
  }
})
