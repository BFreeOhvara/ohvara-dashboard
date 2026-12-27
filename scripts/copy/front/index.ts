// P1269: the test copy's front door. One tap on the front page signs you in as a made-up person, and the "What's new" list lives here.
// It runs on the test copy and nowhere else: it looks at the address of the database it was given, and stops if that isn't the copy.
// It is not in supabase/functions on purpose, so a normal deploy to live can never pick it up. scripts/copy/web.mjs puts it in place.
//   GET  ?code=…&for=tester|checker|improver   the list as plain words, for a bot. An empty list, or a builder at work, says so in one line
//   POST { code, do: 'enter', who }            a one-time link for one of the people below
//   POST { code, do: 'news' }                  the list for the front page
//   POST { code, do: 'tick', id, bot, said? }  a bot did this one
import { createClient } from 'npm:@supabase/supabase-js'

const COPY = 'vypxkgwhhhsfdyehubnm', url = Deno.env.get('SUPABASE_URL') ?? ''
const isCopy = url === `https://${COPY}.supabase.co`
// Never test.agent: that one is shown sample info, so nothing it does is really saved.
const own = (n: string) => `${n}@ohvara.internal`
const PEOPLE: Record<string, string> = { agent: 'agent1@example.com', leader: own('test-leader-2'), recruit: own('recruit'), va: own('va'), admin: own('admin'), new: own('empty'), busy: own('full') }
const BOTS = ['tester', 'checker']
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }
const say = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json' } })

Deno.serve(async req => {
  if (!isCopy) return say({ error: 'This only runs on the test copy.' }, 403)
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  try {
    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } }), copy = db.schema('copy')
    const at = new URL(req.url).searchParams, b = req.method === 'POST' ? await req.json().catch(() => ({})) : { code: at.get('code'), do: 'read', for: at.get('for') }
    const { data: web } = await copy.from('web').select('code').maybeSingle()
    if (!web || String(b.code ?? '') !== web.code) return say({ error: 'Open this from the front page.' }, 403)

    if (b.do === 'enter') {
      const email = Object.hasOwn(PEOPLE, String(b.who)) && PEOPLE[b.who]
      if (!email) return say({ error: 'Nobody by that name here.' }, 400)
      const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email })
      if (error) throw error
      return say({ token: data.properties.hashed_token })
    }

    const { data: list, error } = await copy.from('news').select('*').order('id', { ascending: false }).limit(60)
    if (error) throw error
    if (b.do === 'news') return say({ news: list })
    if (b.do === 'read') {
      const bot = String(b.for ?? '')
      if (!BOTS.includes(bot)) return say('Say who you are: for=tester or for=checker.', 400)
      const open = list.filter(n => !n[`${bot}_at`]).reverse()
      if (!open.length) return say('Nothing new. Stop here, there is nothing to do.')
      // A builder at work makes pages slow or half-changed, and a bot would report that as a bug. A turn lasts 10 minutes (turn.mjs). `npm run copy -- busy the Grok bots` keeps it for them.
      const { data: turn } = await copy.from('turn').select('who, what, at').maybeSingle()
      if (turn?.who && !/grok bots/i.test(turn.what ?? '') && Date.now() - Date.parse(turn.at) < 600e3) return say(`Busy. A builder is using the test copy right now, so pages can be slow or broken. ${open.length} new when it's free. Wait 15 minutes and open this list again. Still busy the third time? Stop, and look again the next time you wake.`)
      return say(`${open.length} new. Do the first one, tick it, then the next.\n\n` + open.map(n => [`NUMBER ${n.id} (prompt ${n.prompt})`, `What changed: ${n.changed}`, `Be: ${n.who}`, `Do: ${n.steps}`, `Should happen: ${n.should}`, `Code: ${n.link}`].join('\n')).join('\n\n'))
    }
    if (b.do === 'tick') {
      const bot = String(b.bot ?? ''), id = Number(b.id)
      if (!BOTS.includes(bot) || !Number.isInteger(id)) return say({ error: 'Send the number and bot: tester or checker.' }, 400)
      const { data: done, error: e } = await copy.from('news').update({ [`${bot}_at`]: new Date().toISOString(), [`${bot}_said`]: String(b.said ?? '').slice(0, 300) || null }).eq('id', id).is(`${bot}_at`, null).select('id')
      if (e) throw e
      return say({ ok: true, ticked: done.length > 0, note: done.length ? 'Ticked.' : 'That one was ticked already, or there is no such number.' })
    }
    return say({ error: 'Unknown.' }, 400)
  } catch (e) { console.error('[copy-front]', (e as Error)?.message); return say({ error: "The test copy didn't answer. Try again in a minute." }, 500) }
})
