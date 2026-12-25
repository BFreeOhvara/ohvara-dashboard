// P1248: only for prove.mjs, loaded before the robot's command. One server function (ROBOT_STANDIN: recruit-path | athena) is answered on
// this computer by the code in a throwaway copy (ROBOT_COPY), so a broken one never goes online. The page, the sign-in and the database
// are the real ones, and it only ever works for this robot's own people.
import { chromium } from 'playwright'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { HOME, asPerson, db, scrub } from './lib.mjs'

const NAME = process.env.ROBOT_STANDIN, load = f => import(pathToFileURL(join(process.env.ROBOT_COPY, 'supabase/functions', f)).href)
const { handle, makeAccount } = await load(`${NAME}/core.js`)
const MINE = /^robot\.[a-z]{6}\.[a-z]{2,20}@notices\.ohvara\.com$/
const own = email => { if (!MINE.test(email || '')) throw new Error('Not a robot'); return email }
const SHOWN = ['P0001', '42501']
const rpcOf = c => async (fn, args = {}) => { const { data, error } = await c.rpc(fn, args); if (error) throw Object.assign(new Error(SHOWN.includes(error.code) ? error.message : 'That didn’t save. Try again.'), { shown: SHOWN.includes(error.code), code: error.hint || error.code, raw: `${fn}: ${error.message}` }); return data }
const good = r => { if (r.error) throw r.error; return r.data }

// ── recruit-path ── emails land here instead of going out, and the robot's inbox reads them from here
const mails = []
if (NAME === 'recruit-path') Object.defineProperty(db, 'functions', { value: { invoke: async (_, { body }) => ({ data: { mails: mails.filter(m => m.to === body.to) } }) } })
async function recruit(body, user) {
  if (!['look', 'enter', 'send', 'copy'].includes(body.action)) throw new Error('Not in the proof')
  if (body.id) { const p = good(await db.from('team_people').select('name').eq('id', body.id).single()); if (!/^Robot /.test(p.name)) throw new Error('Not a robot') }
  if (body.email) own(body.email)
  const r = await handle({
    admin: rpcOf(db), user: async () => user, site: HOME, fn: '', over: async () => false, isCron: async () => false, log: () => {},
    send: async m => { mails.unshift({ to: own(m.to), from: m.from, subject: m.subject, at: new Date().toISOString(), text: m.text, links: m.text.match(/https:\/\/\S+/g) || [] }); return true },
    account: {
      create: email => makeAccount(db, own(email)),
      email: async id => good(await db.auth.admin.getUserById(id)).user.email,
      setEmail: async () => { throw new Error('Not in the proof') },
      code: async email => good(await db.auth.admin.generateLink({ type: 'magiclink', email: own(email) })).properties.hashed_token,
    },
  }, body, null)
  return [r.status, r.body]
}

// ── athena ── The pretend AI refuses a list with more than 16 strict tools, in the AI company's words. On Dec 23 the real one took an
// agent's list (13 or 14) and refused a Team Leader's (18 and up); its exact limit isn't published. It looks a client up like she would.
async function ai(b) {
  const strict = b.tools.filter(t => t.strict).length, done = b.messages.at(-1).content, text = JSON.stringify(b.messages)
  if (strict > 16) throw new Error(`claude 400 Schema is too complex for compilation. (${strict} strict tools)`)
  const usage = { input_tokens: 1, output_tokens: 1 }, found = Array.isArray(done) && done.find(c => c.type === 'tool_result')
  const who = /my client (Robot \w+)/.exec(text)?.[1] || ''
  if (!found) return { stop_reason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'toolu_robot', name: 'look_up', input: { name: who, said: who } }] }
  const said = typeof found.content === 'string' ? found.content : JSON.stringify(found.content)
  if (process.env.ROBOT_SHOW) console.log(scrub(said).slice(0, 900))
  const pays = /monthly[a-z_ "\\]*:?[ $"\\]*(\d+)/i.exec(said)?.[1] || /\$(\d+)(?:\.\d+)? ?(?:a|per) month/i.exec(said)?.[1]
  return { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: pays ? `$${pays} a month.` : 'I couldn’t find that.' }] }
}
async function athena(body, user) {
  if (body.action !== 'say' || !user) throw new Error('Not in the proof')
  const no = async () => { throw new Error('Not in the proof') }, admin = rpcOf(db)
  // a broken answer must never ring a real person's phone from here
  return [200, await handle(body, { me: user.id, db: { rpc: user.rpc, fn: no, insert: no }, admin: async (fn, a) => fn === 'route_notify_admins' ? 0 : admin(fn, a), recent: async () => ({ all: [], mine: [] }), call: ai, log: () => {}, now: new Date() })]
}

async function answer(route) {
  const req = route.request(), token = (req.headers().authorization || '').replace(/^Bearer\s+/i, ''); let out
  try {
    const { data } = token.startsWith('eyJ') ? await db.auth.getUser(token) : {}, user = data?.user && { id: data.user.id, email: own(data.user.email), rpc: rpcOf(asPerson({ access_token: token })) }
    out = await (NAME === 'athena' ? athena : recruit)(JSON.parse(req.postData() || '{}'), user)
  } catch (e) { console.log(`     stand-in ${NAME}: ${scrub(e.raw || e.message)}`); out = [400, { error: e.shown ? e.message : 'That didn’t work. Try again.', code: e.shown ? e.code : undefined }] }
  await route.fulfill({ status: out[0], headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify(out[1]) }).catch(() => {})
}
// Every window the robot opens sends that one call here; everything else goes through its guard as always.
const launch = chromium.launch.bind(chromium)
chromium.launch = async o => {
  const b = await launch(o), fresh = b.newContext.bind(b)
  b.newContext = async o => { const c = await fresh(o), page = c.newPage.bind(c); c.newPage = async () => { const p = await page(); await p.route(`**/functions/v1/${NAME}`, answer); return p }; return c }
  return b
}
