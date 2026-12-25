// P1248: the robot tester. Made-up people on the test copy open the portal and use it like a person would, then everything they made is taken
// away again. What broke goes on the robot's bug list in the vault, one line and one picture each. How it works: the vault's Robot Tester P1248.
//   npm run copy -- portal                       first: build this folder's portal so it talks to the copy
//   npm run robot -- leads recruits              after a prompt: the pages and jobs of the parts it touched
//   npm run robot                                everything (about half an hour)
//   npm run robot -- --jobs sold,quicklog        only those jobs (--jobs alone = all of them)     --walk = only the pages
//   npm run robot -- --pages /agent/leads        only those pages      --kinds leader,va   --sizes phone   --themes dark   --quick
//   npm run robot -- --open leader /agent/team   a window signed in as a made-up leader, to click around yourself    --phone   --dark
//   --dry         put nothing on the bug list, only print       --dist <folder>   show another built portal
//   --everywhere  after cleaning up, look in every table for something a new job left behind       --night   the 3 AM run (night.mjs)
// Exit code: 0 all good, 1 something failed, 2 a wrong word on the command line.
import { chromium } from 'playwright'
import { TEAM, breather, checkPortal, cleanup, db, giveBack, make, newRun, open, problem, scrub, settle, sql, takeTurn, track } from './lib.mjs'
import { closeNight } from './list.mjs'
import { crashLines, merge, report } from './report.mjs'
import { walk } from './walk.mjs'
import { jobs } from './jobs/index.mjs'

const FLAGS = { walk: 0, jobs: 1, pages: 1, kinds: 1, sizes: 1, themes: 1, quick: 0, open: 1, phone: 0, dark: 0, dry: 0, dist: 1, everywhere: 0, night: 0 }
const KINDS = ['recruit', 'va', 'admin', 'full', 'empty', 'leader'], SIZES = ['computer', 'phone'], THEMES = ['light', 'dark'], WIDE = { computer: 1280, phone: 390 }
// The parts of Ohvara a builder can name. A job says its own area.
const AREAS = {
  leads: { pages: ['/agent/leads', '/agent/inbounds', '/agent/activity'] }, calendar: { pages: ['/agent', '/agent/calendar'] }, clients: { pages: ['/agent/clients', '/agent/submit'] }, team: { pages: ['/agent/team', '/recruits'] },
  recruits: { pages: ['/recruit', '/recruits'] }, billing: { pages: ['/agent/billing'] }, settings: { pages: ['/settings', '/agent/more'] }, messages: { pages: ['/messages'] }, athena: { pages: [] }, va: { kinds: ['va'] }, admin: { kinds: ['admin'] },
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
let run = null, browser = null, stopping = false, failed = false, broke = false, ending = null, count = {}
const problems = [], making = new Set(), shared = {}
const keep = p => { making.add(p); p.catch(() => {}).finally(() => making.delete(p)); return p }
const itself = e => { failed = broke = true; log(`The robot itself broke: ${scrub(e.stack || e.message)}`) }

// What the walk and the jobs are handed.
const ctx = {
  get run() { return run }, db, sql, team: TEAM, quick: !!opt.quick, problems, log, settle, breather,
  // a robot of its own for one job; it may change it as it likes. as: its own word when a run needs two of a kind
  fresh: (kind, o) => stopping ? Promise.reject(new Error('The run is ending')) : keep(make(run, kind, o)),
  // the run's one robot of a kind, made the first time it's asked for: only for looking
  person: kind => shared[kind] ??= ctx.fresh(kind),
  open: (person, o = {}) => open(browser, person, { dist: opt.dist, ...o }),
  track: (table, id) => track(run, table, id),
  // fail(page, { kind, did: 'opened Leads', saw: 'a blank page', key? }): one failure, with its picture
  fail: async (page, what) => { const p = await problem(page, what); problems.push(p); log(`  FAIL ${p.key}`); return p },
}

async function job(name, size) {
  const t = Date.now(), before = problems.length; let timer
  const pagesOpen = [], mine = Object.create(ctx, { open: { value: async (...a) => { const p = await ctx.open(...a); pagesOpen.push(p); return p } } })
  try { await Promise.race([jobs[name].run(mine, WIDE[size]), new Promise((_, no) => { timer = setTimeout(() => no(new Error('it did not finish in time')), JOB_LIMIT) })]) }
  catch (e) {
    if (stopping) return
    const page = pagesOpen.filter(p => !p.isClosed()).pop() || pagesOpen.at(-1)
    await ctx.fail(page, { kind: 'job', did: e.did || `did the "${name}" job on a ${size}`, saw: scrub(e.saw || e.message).split(' Call log')[0].slice(0, 260), key: `job ${name} stopped` })
  } finally { clearTimeout(timer); await Promise.allSettled(pagesOpen.map(p => p.leave())) }
  count.jobs = (count.jobs || 0) + 1
  log(`${problems.length === before ? 'ok  ' : 'BAD '} job ${name}, ${size} (${Math.round((Date.now() - t) / 1000)} s)`)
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
const abort = (why, code) => { if (!stopping) { broke = true; log(`Stopping: ${why}. Cleaning up first.`) } end().then(giveBack).finally(() => process.exit(code)) }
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
  await takeTurn()
  run = newRun(); log(`Robot run ${run.id}${opt.dry ? ' (dry)' : ''}: ${opt.open ? `a window as ${opt.open}` : [walks.length && 'pages', jobsToo && `jobs ${names.join(', ')}`].filter(Boolean).join(' and ')}`)
  if (opt.open) await look()
  else {
    setTimeout(() => abort(`it ran longer than ${LIMIT / 60e3} minutes`, 1), LIMIT).unref()
    browser = await chromium.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
    for (const w of walks) if (!stopping) await walk(ctx, { kinds, pages, sizes, themes, ...w }).then(c => { for (const k in c) count[k] = (count[k] || 0) + c[k] }, e => { if (!stopping) itself(e) })
    if (jobsToo) for (const n of names) for (const s of sizes) if (!stopping) { await breather(); await job(n, s) }
    if (!stopping) {
      problems.push(...await crashLines(run))
      const r = await report(problems, { dry: !!opt.dry, log }), n = merge(problems).length, minutes = Math.round((Date.now() - began) / 60e3)
      if (n) failed = true
      const said = `${[count.pages && `${count.pages} pages, ${count.popups} buttons`, count.jobs && `${count.jobs} jobs`].filter(Boolean).join(', ')}. ${n ? `${r.filed.length} new, ${r.known.length} already on the list` : 'Nothing broke'}. ${minutes} minutes.`
      log(said)
      if (opt.night && !opt.dry) closeNight(broke ? `${said} The robot itself broke part way, so this wasn't everything.` : said, full && !broke ? new Set(problems.map(p => p.key)) : null)
    }
  }
} catch (e) { if (!stopping) itself(e) }
await end()
await giveBack()
process.exit(failed ? 1 : 0)
