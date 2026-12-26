// P1248: answers one server function on this computer instead of on the copy, for one page a robot has open. Two uses:
//   athena        the copy has no AI key, so her real code runs here and only the AI's own words pretend: the job says what she would (brain)
//   recruit-path  prove.mjs puts an old bug back in a throwaway folder, and the page is answered by that folder's code
// The page, the sign-in and the database stay the real ones on the copy, and it only ever answers for robot people.
//   await standIn(page, 'athena', { brain })     folder: whose code, this one unless told otherwise (ROBOT_CODE, set by prove.mjs)
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { COPY, cli, json, keys } from '../copy/db.mjs'
import { db, scrub } from './lib.mjs'

const HERE = fileURLToPath(new URL('../../', import.meta.url)), BROKEN = process.env.ROBOT_CODE
const { url: URL_, anon: ANON } = await keys()
const MINE = /^robot\.[a-z]{6}\.[a-z]{2,20}@notices\.ohvara\.com$/
const own = email => { if (!MINE.test(email || '')) throw new Error('Not a robot'); return email }
const good = r => { if (r.error) throw r.error; return r.data }

// Does the copy have an AI key? Then Athena is asked for real. Names only, asked once a run. A folder under test is never the one online.
let key
export const realAI = () => BROKEN ? Promise.resolve(false) : key ??= cli(['secrets', 'list', `--remote=${COPY}`, '--output-format', 'json'], { ms: 60e3 }).then(s => json(s).secrets.some(x => x.name === 'ANTHROPIC_API_KEY'))

// What each function's index.ts says to a person when the database refuses.
const SAYS = {
  athena: e => ['P0001', '42501', '22023', '55000'].includes(e.code) && !/permission denied|row-level|function |column |relation /i.test(e.message),
  'recruit-path': e => ['P0001', '42501'].includes(e.code),
}
const rpcOf = (name, c, clean = x => x) => async (fn, args = {}) => {
  const { data, error } = await c.rpc(fn, clean(args)); if (!error) return data
  const shown = SAYS[name](error); throw Object.assign(new Error(shown ? error.message : 'That didn’t save. Try again.'), { shown, code: error.hint || error.code, raw: `${fn}: ${error.message}` })
}

// ── the pretend AI ── brain({ asked: what they just typed, seen: what her tools answered since }) gives back words, or the tools she uses:
// [name, blanks]. She can only use a tool she was given. It refuses a list with more than 16 strict tools, in the AI company's words: on
// Dec 23 the real one took an agent's list (13 or 14) and refused a Team Leader's (18 and up); its exact limit isn't published.
const pretend = brain => async b => {
  const strict = b.tools.filter(t => t.strict).length; if (strict > 16) throw new Error(`claude 400 Schema is too complex for compilation. (${strict} strict tools)`)
  const seen = b.messages.slice(1).flatMap(m => m.role === 'user' && Array.isArray(m.content) ? m.content.filter(c => c.type === 'tool_result').map(c => JSON.parse(c.content)) : [])
  let next = await brain({ asked: b.messages[0].content.at(-1).text, seen })
  if (Array.isArray(next) && !b.tools.some(t => t.name === next[0])) next = 'I can’t do that one.'
  return { usage: { input_tokens: 1, output_tokens: 1 }, ...(Array.isArray(next) ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `toolu_robot${seen.length}`, name: next[0], input: next[1] }] } : { stop_reason: 'end_turn', content: [{ type: 'text', text: next }] }) }
}
async function athena(load, { brain }) {
  const [{ handle }, { clean }] = await Promise.all([load('athena/core.js'), load('athena/desk.js')]), admin = rpcOf('athena', db, clean), no = async () => { throw new Error('The stand-in doesn\'t do that') }
  return async (body, person) => {
    if (!person || !['say', 'tap', 'undo'].includes(body.action)) return no()
    // the alert to admins after two broken answers is left out: it would stay behind on the copy with no robot's name on it
    return [200, await handle(body, { me: person.id, db: { rpc: rpcOf('athena', person.db, clean), fn: no, insert: no }, admin: async (fn, a) => fn === 'route_notify_admins' ? 0 : admin(fn, a), recent: async () => ({ all: [], mine: [] }), call: pretend(brain), log: (...a) => console.log(`     Athena's code: ${scrub(a.join(' '))}`), now: new Date() })]
  }
}

// ── recruit-path ── an email is written on the copy's caught list, where the real one's would be
async function recruit(load) {
  const { handle, makeAccount } = await load('recruit-path/core.js'), files = db.storage.from('recruit-files')
  return async (body, person) => {
    if (body.id) { const p = good(await db.from('team_people').select('name').eq('id', body.id).maybeSingle()); if (p && !/^Robot /.test(p.name)) throw new Error('Not a robot') }
    const email = async id => own(good(await db.auth.admin.getUserById(id)).user.email)
    const r = await handle({
      admin: rpcOf('recruit-path', db), user: async () => person && { id: person.id, rpc: rpcOf('recruit-path', person.db) }, site: 'https://saintimperialgroup.com', fn: `${URL_}/functions/v1/recruit-path`, over: async () => false, isCron: async () => false, log: m => console.log(`     recruit-path's code: ${scrub(m)}`),
      send: async m => { good(await db.schema('copy').from('caught').insert({ kind: 'email', sent_by: 'recruit-path', to_whom: own(m.to), said: `${m.subject}\n${m.text}`, method: 'POST', url: 'https://api.resend.com/emails', body: { from: m.from, to: [m.to], subject: m.subject, html: m.html, text: m.text } })); return true },
      account: {
        create: e => makeAccount(db, own(e)), email,
        setEmail: async (id, e) => { await email(id); good(await db.auth.admin.updateUserById(id, { email: own(e), email_confirm: true })) },
        remove: async id => { await email(id); good(await db.auth.admin.deleteUser(id, true)) },
        code: async e => good(await db.auth.admin.generateLink({ type: 'magiclink', email: own(e) })).properties.hashed_token,
      },
      upload: async path => { const d = good(await files.createSignedUploadUrl(path)); return { path, token: d.token, url: d.signedUrl } }, removeFiles: async l => good(await files.remove(l)), sign: async path => good(await files.createSignedUrl(path, 120, { download: true })).signedUrl,
    }, body, null)
    return [r.status, r.body]
  }
}

const PARTS = { athena, 'recruit-path': recruit }
export async function standIn(page, name, { folder = BROKEN || HERE, ...how } = {}) {
  const run = await PARTS[name](f => import(pathToFileURL(join(folder, 'supabase/functions', f)).href), how)
  await page.route(`**/functions/v1/${name}`, async route => {
    const req = route.request(), token = (req.headers().authorization || '').replace(/^Bearer\s+/i, ''); let out
    try {
      const u = token.startsWith('eyJ') && token !== ANON ? (await db.auth.getUser(token)).data?.user : null
      const person = u && { id: u.id, email: own(u.email), db: createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } }) }
      out = await run(JSON.parse(req.postData() || '{}'), person)
    } catch (e) { if (!e.shown) console.log(`     stand-in ${name}: ${scrub(e.raw || e.message)}`); out = [400, { error: e.shown ? e.message : 'That didn’t work. Try again.', code: e.shown ? e.code : undefined }] }
    await route.fulfill({ status: out[0], headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify(out[1]) }).catch(() => {})
  })
}

// prove.mjs loads this file in front of the robot's own command with ROBOT_STANDIN set: then every window it opens is answered like that,
// so a job that knows nothing of stand-ins can be shown a broken function.
if (process.env.ROBOT_STANDIN) {
  const launch = chromium.launch.bind(chromium)
  chromium.launch = async o => {
    const b = await launch(o), fresh = b.newContext.bind(b)
    b.newContext = async o => { const c = await fresh(o), page = c.newPage.bind(c); c.newPage = async () => { const p = await page(); await standIn(p, process.env.ROBOT_STANDIN); return p }; return c }
    return b
  }
}
