// P1248: the robot tester. Made-up people on the test copy open the portal and use it like a person would, then everything they made is taken
// away again. What broke goes on the robot's bug list in the vault, one line and one picture each. How it works: the vault's Robot Tester P1248.
//   npm run copy -- portal                       first: build this folder's portal so it talks to the copy
//   npm run robot -- leads recruits              after a prompt: the pages and jobs of the parts it touched
//   npm run robot                                everything (about half an hour)
//   npm run robot -- --jobs sold,quicklog        only those jobs (--jobs alone = all of them)     --walk = only the pages
//   npm run robot -- --pages /agent/leads        only those pages      --kinds leader,va   --sizes phone   --themes dark   --quick
//   npm run robot -- --open leader /agent/team   a window signed in as a made-up leader, to click around yourself    --phone   --dark
//   --dry         put nothing on the bug list, only print       --dist <folder>   show another built portal
//   --everywhere  after cleaning up, look in every table for something a new job left behind
//   --night   the 3 AM run (night.mjs)     --mixed   the copy has a builder's change on it, so nothing on the list counts as fixed
// Exit code: 0 nothing new broke, 1 something new broke or couldn't be checked, 2 a wrong word on the command line.
import { chromium } from 'playwright'
import { SLOW, TEAM, breather, calm, checkPortal, cleanup, copyWas, db, gist, giveBack, make, merge, newRun, open, patient, problem, scrub, settle, sql, takeTurn, tired, track, waited, worn } from './lib.mjs'
import { forgetQueries } from '../copy/db.mjs'
import { behind } from './behind.mjs'
import { closeNight } from './list.mjs'
import { crashLines, report } from './report.mjs'
import { walk } from './walk.mjs'
import { jobs } from './jobs/index.mjs'

const FLAGS = { walk: 0, jobs: 1, pages: 1, kinds: 1, sizes: 1, themes: 1, quick: 0, open: 1, phone: 0, dark: 0, dry: 0, dist: 1, everywhere: 0, night: 0, mixed: 0 }
const KINDS = ['visitor', 'recruit', 'va', 'admin', 'full', 'empty', 'leader'], SIZES = ['computer', 'phone'], THEMES = ['light', 'dark'], WIDE = { computer: 1280, phone: 390 }
// The parts of Ohvara a builder can name. A job says its own area.
const AREAS = {
  leads: { pages: ['/agent/leads', '/agent/inbounds', '/agent/activity'] }, calendar: { pages: ['/agent', '/agent/calendar'] }, clients: { pages: ['/agent/clients', '/agent/submit'] }, team: { pages: ['/agent/team', '/recruits'] },
  recruits: { pages: ['/recruit/today', '/recruit/steps', '/recruit/info', '/recruit/team', '/recruits'] }, billing: { pages: ['/agent/billing'] }, pay: { pages: ['/agent/pay'] }, settings: { pages: ['/settings', '/agent/more'] }, messages: { pages: ['/messages'] }, athena: { pages: [] }, va: { kinds: ['va'] }, admin: { kinds: ['admin'] },
}
const wrong = why => { console.error(why); process.exit(2) }
const opt = {}, areas = [], places = []
for (let a = process.argv.slice(2), i = 0; i < a.length; i++) {
  const k = a[i].replace(/^--/, ''), at = a[i].replace(/^[A-Z]:\/.*?\/Git(?=\/)/i, '')   // Git Bash turns "/agent" into a folder on this computer
  if (!a[i].startsWith('--')) { if (at.startsWith('/')) places.push(at); else if (AREAS[k]) areas.push(k); else wrong(`No part called "${k}". There is: ${Object.keys(AREAS).join(', ')}`); continue }
  if (!(k in FLAGS)) wrong(`I don't know "${a[i]}". Words: ${Object.keys(FLAGS).map(f => `--${f}`).join(' ')}`)
  opt[k] = FLAGS[k] && a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true
  if (FLAGS[k] && opt[k] === true && k !== 'jobs') wrong(`--${k} needs something after it`)
}
const list = (v, from, what) => { const x = typeof v === 'string' ? v.split(',').map(s => s.trim().replace(/^[A-Z]:\/.*?\/Git(?=\/)/i, '')).filter(Boolean) : from; if (from) for (const y of x) if (!from.includes(y)) wrong(`No ${what} called "${y}". There is: ${from.join(', ')}`); return x }
const named = areas.map(a => AREAS[a]), area = named.length > 0
const kinds = list(opt.kinds, KINDS, 'kind'), sizes = list(opt.sizes, SIZES, 'size'), themes = list(opt.themes, THEMES, 'theme'), pages = list(opt.pages, null)
const names = area && !opt.jobs ? Object.keys(jobs).filter(j => areas.includes(jobs[j].area)) : list(opt.jobs, Object.keys(jobs), 'job')
const onlyPages = opt.walk || pages || opt.kinds || opt.themes
const walks = area ? [named.some(a => a.pages?.length) && { pages: named.flatMap(a => a.pages || []) }, ...named.filter(a => a.kinds).map(a => ({ kinds: a.kinds }))].filter(Boolean) : opt.jobs && !onlyPages ? [] : [{ pages }]
const jobsToo = opt.jobs || (area && names.length) || !onlyPages
const full = !area && !opt.jobs && !onlyPages && !opt.sizes && !opt.quick && !opt.dist
const LIMIT = (full ? 120 : 45) * 60e3, JOB_LIMIT = 4 * 60e3

const began = Date.now(), log = s => console.log(s)
let run = null, browser = null, stopping = false, failed = false, broke = false, cut = '', ending = null, telling = null, count = {}
const problems = [], unchecked = [], making = new Set(), shared = {}, taken = new Set()
const keep = p => { making.add(p); p.catch(() => {}).finally(() => making.delete(p)); return p }
const itself = e => { failed = broke = true; log(e.slow || tired(e) ? `The copy isn't answering, so the robot stopped${run ? '' : ' and nothing ran'}. It may need to sleep and wake, see "It can get stuck" in Test Copy P1259. (${scrub(e.message).slice(0, 160)})` : `The robot itself broke: ${scrub(e.stack || e.message)}`) }

// What the walk and the jobs are handed.
const ctx = {
  get run() { return run }, db, sql, team: TEAM, quick: !!opt.quick, problems, log, settle, breather,
  // a robot of its own for one job; it may change it as it likes. as: its own word when a run needs two of a kind. A word that was used already gets
  // one more letter, so a second go never trips over the first one's people.
  fresh: (kind, o) => {
    if (stopping) return Promise.reject(new Error('The run is ending'))
    const word = o?.as || kind; let as = word
    for (let n = 1; taken.has(as) && kind !== 'admin'; n++) as = `${word}${String.fromCharCode(97 + n)}`
    taken.add(as); return keep(make(run, kind, { ...o, as }))
  },
  // the run's one robot of a kind, made the first time it's asked for: only for looking
  person: kind => shared[kind] ??= ctx.fresh(kind).catch(e => { delete shared[kind]; throw e }),
  over: () => stopping,
  // what couldn't be checked. at: how its lines on the bug list look, so they stay there. small: a button, not a whole page or job
  skip: (what, at, small) => { if (!unchecked.some(u => u.what === what && u.at === at)) unchecked.push({ what, at, small }) },
  open: (person, o = {}) => open(browser, person, { dist: opt.dist, ...o }),
  track: (table, id) => track(run, table, id),
  // fail(page, { kind, did: 'opened Leads', saw: 'a blank page', key? }): one failure, with its picture
  fail: async (page, what) => { const p = await problem(page, what); problems.push(p); told(p); return p },
}
const told = p => log(`  FAIL ${p.did}, and saw: ${p.saw}  [${p.key}]`)

// One go at a job, with what broke in a list of its own. again: with new people, so nothing of the first go is in the way.
async function go(name, size, again) {
  const found = [], opened = [], was = copyWas.slow, t = Date.now(), w = waited(); let over = false, timer
  const still = () => { if (over) throw new Error('This job is over') }   // a job that ran out of time must not open another window
  const mine = Object.create(ctx, {
    open: { value: async (...a) => { still(); const p = await ctx.open(...a); if (over) await p.leave(); still(); opened.push(p); return p } },
    fail: { value: async (page, what) => { if (over) return null; const p = await problem(page, what); found.push(p); told(p); return p } },
    ...(again && { crew: { value: second } }),
  })
  try { await Promise.race([jobs[name].run(mine, WIDE[size]), new Promise((_, no) => { timer = setInterval(() => { if (Date.now() - t - (waited() - w) > JOB_LIMIT) no(Object.assign(new Error('it did not finish in time'), { late: true })) }, 1000) })]) }
  catch (e) {
    if (e.slow || stopping) return { slow: true, found, unchecked: true }
    const saw = scrub(e.saw || e.message).split(' Call log')[0].slice(0, 260)
    const last = opened.filter(p => !p.isClosed()).pop() || opened.at(-1)
    await mine.fail(last, { kind: 'job', did: e.did || (last?.at ? `${last.at} (the "${name}" job)` : `did the "${name}" job on a ${size}`), saw, late: !!e.late || e.name === 'TimeoutError', key: `job ${name} stopped ${gist(saw)}` })
  } finally { over = true; clearInterval(timer); await Promise.allSettled(opened.map(p => p.leave())) }
  return { found, slow: copyWas.slow > was }
}
// The robots the jobs share the second time around (kit.mjs, worker and boss).
const second = {}
// Something that didn't come in time (late) while the copy was slow is no proof: the job is done once more, and when it's slow again that part
// wasn't checked. Everything else that was found counts, whatever the second go says.
async function job(name, size) {
  const t = Date.now(), one = await go(name, size), sure = one.found.filter(p => !p.late); let r = one
  if (one.slow && (one.unchecked || one.found.length > sure.length) && !stopping && !worn()) { log('     The copy was slow just then. Once more, with new people'); await calm(); r = await go(name, size, true) }
  if (stopping) return problems.push(...sure)
  const found = r.slow ? r.found.filter(p => !p.late) : r.found, all = r === one ? found : [...sure, ...found]
  problems.push(...all); count.jobs = (count.jobs || 0) + 1
  if (r.unchecked || found.length < r.found.length) { ctx.skip(`${name} on a ${size}`, `job ${name} `); if (!all.length) return log(`SKIP job ${name}, ${size}: ${SLOW}`) }
  log(`${all.length ? 'BAD ' : 'ok  '} job ${name}, ${size} (${Math.round((Date.now() - t) / 1000)} s)`)
}

// Everything made is taken away, whatever happened. Runs once, however many times it's asked.
const end = () => ending ??= (async () => {
  stopping = true
  await browser?.close().catch(() => {})
  await Promise.allSettled([...making])
  if (!run) return
  for (let n = 1; ; n++) {
    try { const c = await cleanup(run, { everywhere: !!opt.everywhere }); log(`Taken away: ${c.accounts} accounts, ${c.leads} leads, ${c.clients} clients, ${c.people} Tracker people${c.old ? `, and what ${c.old} crashed runs left` : ''}.${opt.everywhere ? ' Nothing left in any table.' : ''}`); return }
    catch (e) { if (n === 3 || /Left behind/.test(e.message)) { failed = true; log(`NOT CLEAN: ${e.message}. The next run tries again after 3 hours.`); return } await new Promise(r => setTimeout(r, 2000 * n)) }
  }
})()
// What broke goes on the list, also when the run is stopped half way.
const tell = () => telling ??= (async () => {
  problems.push(...await crashLines(run).catch(e => { itself(e); return [] }))
  const r = await report(problems, { dry: !!opt.dry, mixed: !!opt.mixed, log }), n = merge(problems).length, minutes = Math.round((Date.now() - began) / 60e3)
  const missed = [...new Set(unchecked.filter(u => !u.small).map(u => u.what))], stuck = unchecked.filter(u => u.small).length
  if (stuck) missed.push(`${stuck} button${stuck > 1 ? 's' : ''} it couldn't press`)
  if (r.filed.length || unchecked.some(u => !u.small)) failed = true
  const said = `${[count.pages && `${count.pages} pages, ${count.popups} buttons`, count.jobs && `${count.jobs} jobs`].filter(Boolean).join(', ') || '0 jobs'}. ${n ? `${r.filed.length} new, ${r.known.length} already on the list` : broke ? 'Nothing broke in what it did see' : 'Nothing broke'}. ${minutes} minutes.${missed.length ? ` Not checked: ${missed.length > 7 ? [...missed.slice(0, 6), `${missed.length - 6} more`].join(', ') : missed.join(', ')}.` : ''}`
  log(said); log(`It asked the copy ${copyWas.asked} things and got ${(copyWas.bytes / 1e6).toFixed(0)} MB back.${copyWas.slow ? ` ${copyWas.slow} answers were slow.` : ''}`)
  // what a job that failed, or a page nobody saw, would have found further on is still on the list
  const half = [...unchecked.map(u => u.at), ...problems.map(p => /^job \w+ /.exec(p.key)?.[0])].filter(Boolean)
  if (opt.night && !opt.dry) closeNight(broke ? `${said} It stopped part way, so this wasn't everything.${cut && ` Why: ${cut}.`}` : said, full && !broke && !opt.mixed ? { bad: new Set(problems.map(p => p.key)), unseen: key => half.some(h => key.includes(h)) } : undefined)
})()
const abort = (why, code) => { if (!stopping) { broke = stopping = true; cut = why; log(`Stopping: ${why}. Cleaning up first.`) } (run && !opt.open ? tell().catch(e => log(scrub(e.message))) : Promise.resolve()).then(end).then(giveBack).finally(() => process.exit(code)) }
process.on('SIGINT', () => abort('Ctrl C', 130)); process.on('SIGTERM', () => abort('asked to stop', 143)); process.on('SIGBREAK', () => abort('asked to stop', 130))
process.on('uncaughtException', e => abort(scrub(e.message), 1)); process.on('unhandledRejection', e => { if (!stopping) abort(scrub(e?.message || e), 1) })

// A window a person can click around in, signed in as a made-up one of a kind. Everything works, texts and charges included: on the copy they
// are only written down. It ends when the window is closed.
async function look() {
  list(opt.open, KINDS, 'kind')
  browser = await chromium.launch({ headless: false, channel: 'chrome', args: ['--window-position=40,20'] })
  const who = await ctx.fresh(opt.open), page = await ctx.open(who, { wide: opt.phone ? 390 : 1280, theme: opt.dark ? 'dark' : 'light', allow: 'all', path: places[0] || { recruit: '/recruit', va: '/fulfillment', admin: '/admin' }[opt.open] || '/agent' })
  log(`Open as ${who.name}. Close the window when you're done; what you made is taken away then.`)
  await new Promise(ok => { page.on('close', ok); browser.on('disconnected', ok) })
}

try {
  checkPortal(typeof opt.dist === 'string' ? opt.dist : undefined)
  if (opt.night) patient(60 * 60e3)   // nobody is there to try again in the morning
  await takeTurn()
  run = newRun(); log(`Robot run ${run.id}${opt.dry ? ' (dry)' : ''}: ${opt.open ? `a window as ${opt.open}` : [walks.length && 'pages', jobsToo && `jobs ${names.join(', ')}`].filter(Boolean).join(' and ')}`)
  if (opt.open) await look()
  else {
    // waiting for the copy doesn't count, but a night has an end: night.mjs stops it for good after 150 minutes
    const from = Date.now(), idle = waited()
    setInterval(() => {
      if (Date.now() - from - (waited() - idle) > LIMIT) abort(`it ran longer than ${LIMIT / 60e3} minutes`, 1)
      else if (opt.night && Date.now() - began > 140 * 60e3) abort('it was still waiting for the copy after 140 minutes', 1)
      else if (worn()) abort('the copy stayed too slow. When nobody is testing there and it still is, it needs to sleep and wake (Test Copy P1259, "It can get stuck")', 1)
    }, 5000).unref()
    if (full || area) try { for (const p of behind()) { problems.push(p); told(p) } } catch (e) { ctx.skip(`buttons with nothing behind them (${scrub(e.message)})`, 'nothing behind ') }
    if (opt.night) await forgetQueries()   // a day of testing is in it (scripts/copy/db.mjs)
    browser = await chromium.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
    for (const w of walks) if (!stopping) await walk(ctx, { kinds, pages, sizes, themes, ...w }).then(({ whole, ...c }) => { if (!whole) broke = true; for (const k in c) count[k] = (count[k] || 0) + c[k] }, e => { if (!stopping) itself(e) })
    if (jobsToo) for (const n of names) for (const s of sizes) if (!stopping) { await breather(); await job(n, s) }
  }
} catch (e) { if (!stopping) itself(e) }
if (stopping) await new Promise(() => {})   // abort() reports, cleans up and ends it
if (run && !opt.open) await tell().catch(itself)
await end()
await giveBack()
process.exit(failed ? 1 : 0)
