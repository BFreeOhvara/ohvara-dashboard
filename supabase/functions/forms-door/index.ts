// forms-door — P1239. Where the forms bot (a Grok Bot) asks which form to fill in next, and says what happened. It gets one form at a time,
// with the answers already chosen; it can't look anybody up. Off until an admin turns it on for a team. A test team only ever gets the practice pages.
//
// Deployed with verify_jwt OFF (the bot has no login; its own key is checked in core.js against its hash):
//   supabase functions deploy forms-door --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
//   POST, Authorization: Bearer fdoor_...
//     { type: 'next' }                              → one job: the page, each field with its answer, the button, links for files and the picture
//     { type: 'done', job, did, read?, said?, pressed? }   did: filled | sent | failed | changed | signed_out
//   GET  ?file=<link>     one file, once
//   POST ?picture=<link>  one picture, once: the image itself, or { "data": "<base64>" }
import { createClient } from 'npm:@supabase/supabase-js'
import { handle } from './core.js'
import { overLimit } from '../_shared/rateHit.ts'

const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const FILES = db.storage.from('recruit-files')
const deps = {
  rpc: async (fn: string, args: Record<string, unknown>) => { const { data, error } = await db.rpc(fn, args); if (error) throw Object.assign(new Error(error.message), { code: `${fn} ${error.code}` }); return data },
  over: (bucket: string, key: string | null, max: number, seconds: number) => overLimit(db, bucket, key, max, seconds),
  get: async (path: string) => { const { data, error } = await FILES.download(path); if (error) throw Object.assign(error, { code: 'file' }); return { bytes: new Uint8Array(await data.arrayBuffer()), type: data.type || 'application/octet-stream' } },
  put: async (path: string, bytes: Uint8Array, type: string) => { const { error } = await FILES.upload(path, bytes, { contentType: type }); if (error) throw Object.assign(error, { code: 'picture' }) },
  drop: async (paths: string[]) => { const { error } = await FILES.remove(paths); if (error) throw error },
  url: `${URL_}/functions/v1/forms-door`,
  now: () => new Date(),
}

// Nothing here is for a browser, so no website may call it.
Deno.serve(async req => {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Type': 'application/json' }
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null
    if (Number(req.headers.get('content-length') || 0) > 9 * 1024 * 1024) return new Response(JSON.stringify({ error: 'Too big.' }), { status: 413, headers })
    const r = await handle(deps, { method: req.method, auth: req.headers.get('authorization'), params: new URL(req.url).searchParams, bytes: new Uint8Array(await req.arrayBuffer()), ip })
    if (r.file) return new Response(r.file, { status: 200, headers: { ...headers, 'Content-Type': r.type, 'Content-Disposition': `attachment; filename="${r.name}"` } })
    return new Response(JSON.stringify(r.body), { status: r.status, headers })
  } catch (err) {
    // The kind of error only: never a name or anything that was sent.
    console.error('[forms-door]', (err as { code?: string })?.code ?? 'error')
    return new Response(JSON.stringify({ error: 'Ohvara had trouble. Wait a minute and try once more.' }), { status: 500, headers })
  }
})
