// P1288 — an account that only looks (profiles.ghost). The database refuses its own writes (migration 414); the functions here work with the
// service key, so the ones that save, send, call or charge for the person signed in ask first.
//
//   Deno.serve(lookOnly(async req => { ... }))                    refuses every POST from such an account
//   Deno.serve(lookOnly(handler, body => body.action === 'look')) lets the named reads through
//
// Only the account's own sign-in counts, read from the token before anybody has checked it: a made-up token can only get itself refused here,
// and the function still checks the real one. A new function that acts for the person signed in needs this, or its line in src/p1288.test.js.
import { createClient } from 'npm:@supabase/supabase-js'

export const LOOK_ONLY = 'This is real information, so nothing is saved from here.'

/** Who a sign-in says it is; null for the server's own keys, a missing one, or anything that isn't a person's. */
export function personOf(authorization: string | null): string | null {
  try {
    const part = (authorization ?? '').replace(/^Bearer\s+/i, '').split('.')[1]
    const p = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')))
    return p.role === 'authenticated' && /^[0-9a-f-]{36}$/i.test(p.sub) ? p.sub : null
  } catch { return null }
}

type Ask = (id: string) => Promise<{ data: { ghost?: boolean } | null; error: { code?: string } | null }>
let db: ReturnType<typeof createClient> | null = null
const ask: Ask = async id => {
  db ??= createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  // deno-lint-ignore no-explicit-any
  return await (db as any).from('profiles').select('ghost').eq('id', id).maybeSingle()
}

/** Does this person only look? A database without the column has nobody like that. No answer after a second try: that's an error, never a yes or a no. */
export async function looksOnly(id: string, q: Ask = ask): Promise<boolean> {
  for (let n = 0; ; n++) {
    const { data, error } = await q(id)
    if (!error) return data?.ghost === true
    if (error.code === '42703') return false
    if (n) throw new Error(`lookOnly: ${error.code ?? 'no answer'}`)
  }
}

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' }
const answer = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: cors })

// deno-lint-ignore no-explicit-any
export function lookOnly(handler: (req: Request) => Response | Promise<Response>, open?: (body: any) => boolean, q: Ask = ask) {
  return async (req: Request): Promise<Response> => {
    const me = req.method === 'OPTIONS' ? null : personOf(req.headers.get('Authorization'))
    if (me) {
      let only = false
      try { only = await looksOnly(me, q) } catch (e) { console.error((e as Error).message); return answer({ error: 'That didn’t go through. Try again.' }, 503) }
      if (only && !(open && open(await req.clone().json().catch(() => ({}))))) return answer({ error: LOOK_ONLY, code: 'ghost' }, 403)
    }
    return handler(req)
  }
}
