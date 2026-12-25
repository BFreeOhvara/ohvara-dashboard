// P1248: the robot tester. Real test accounts open the live portal and use it, then everything they made is removed.
//   node scripts/robot/index.mjs                         everything
//   --walk                                               only the walk through every page
//   --jobs [sold,booking]                                only the main jobs (all, or the named ones)
//   --kinds empty,leader  --pages /agent/leads,/settings  --sizes phone  --themes dark     only that part of the walk
//   --quick                                              the short walk (light on a computer, dark on a phone)
//   --dist dist                                          show a built copy instead of the live files (still the live database)
//   --dry                                                file nothing on the bug list, only print
//   --sweep                                              only remove what crashed runs left
// Exit code: 0 all good, 1 something failed, 2 a wrong word on the command line.
import { chromium } from 'playwright'
import { TEAM, cleanup, db, giveBack, make, newRun, open, problem, scrub, settle, signIn, sweep, track } from './lib.mjs'
import { crashLines, merge, report } from './report.mjs'
import { walk } from './walk.mjs'
import { jobs } from './jobs.mjs'

const FLAGS = { walk: 0, jobs: 1, kinds: 1, pages: 1, sizes: 1, themes: 1, quick: 0, dist: 1, dry: 0, sweep: 0 }
const KINDS = ['empty', 'full', 'leader', 'recruit', 'va'], SIZES = ['computer', 'phone'], THEMES = ['light', 'dark']
const LIMIT = 25 * 60e3, JOB_LIMIT = 4 * 60e3
const wrong = why => { console.error(why); process.exit(2) }
const opt = {}
for (let a = process.argv.slice(2), i = 0; i < a.length; i++) {
  const k = a[i].replace(/^--/, '')
  if (!a[i].startsWith('--') || !(k in FLAGS)) wrong(`I don't know "${a[i]}". Words: ${Object.keys(FLAGS).map(f => `--${f}`).join(' ')}`)
  opt[k] = FLAGS[k] && a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true
  if (FLAGS[k] && opt[k] === true && k !== 'jobs') wrong(`--${k} needs something after it`)
}
const list = (v, from, what) => { const x = typeof v === 'string' ? v.split(',').map(s => s.trim()).filter(Boolean) : from; if (from) for (const y of x) if (!from.includes(y)) wrong(`No ${what} called "${y}". There is: ${from.join(', ')}`); return x }
const kinds = list(opt.kinds, KINDS, 'kind'), sizes = list(opt.sizes, SIZES, 'size'), themes = list(opt.themes, THEMES, 'theme'), pages = list(opt.pages, null)
const names = list(opt.jobs, Object.keys(jobs), 'job')
const walkToo = opt.walk || opt.pages || opt.kinds || opt.sizes || opt.themes || !opt.jobs, jobsToo = opt.jobs || !(opt.walk || opt.pages || opt.kinds || opt.sizes || opt.themes)

const began = Date.now(), log = s => console.log(s), secs = () => `${Math.round((Date.now() - began) / 1000)} s`
let run = null, browser = null, stopping = false, failed = false, ending = null
const problems = [], making = new Set(), shared = {}
const making_ = p => { making.add(p); p.catch(() => {}).finally(() => making.delete(p)); return p }

// What the walk and the jobs are handed.
const ctx = {
  get run() { return run }, get browser() { return browser }, db, team: TEAM, quick: !!opt.quick, dry: !!opt.dry, dist: opt.dist || null, problems, log,
  // a robot of its own for one job; it may change it as it likes. as: its own word when a run needs two of a kind
  fresh: (kind, o) => stopping ? Promise.reject(new Error('The run is ending')) : making_(make(run, kind, o)),
  // the run's one robot of a kind, made the first time it's asked for: only for looking
  person: kind => shared[kind] ??= ctx.fresh(kind),
  open: (person, o = {}) => open(browser, person, { run, dist: ctx.dist, ...o }),
  track: (table, id) => track(run, table, id), signIn: person => signIn(run, person), settle,
  // fail(page, { kind, did: 'opened Leads', saw: 'a blank page', key? }): one failure, with its picture
  fail: async (page, what) => { const p = await problem(page, what); problems.push(p); log(`  FAIL ${p.key}`); return p },
}

async function job(name) {
  const t = Date.now(), before = problems.length; let timer
  const pagesOpen = [], mine = Object.create(ctx, { open: { value: async (...a) => { const p = await ctx.open(...a); pagesOpen.push(p); return p } } })
  try { await Promise.race([jobs[name](mine), new Promise((_, no) => { timer = setTimeout(() => no(new Error('it did not finish in time')), JOB_LIMIT) })]) }
  catch (e) {
    if (stopping) return
    const page = pagesOpen.filter(p => !p.isClosed()).pop() || pagesOpen.at(-1)
    await ctx.fail(page, { kind: 'job', at: name, did: e.did || `did the "${name}" job`, saw: scrub(e.saw || e.message).split(' Call log')[0].slice(0, 260) })
  } finally { clearTimeout(timer); await Promise.allSettled(pagesOpen.map(p => p.leave())) }
  log(`${problems.length === before ? 'ok  ' : 'BAD '} job ${name} (${Math.round((Date.now() - t) / 1000)} s)`)
}

// Everything made is removed, whatever happened. Runs once, however many times it's asked.
const end = () => ending ??= (async () => {
  stopping = true
  await browser?.close().catch(() => {})
  await Promise.allSettled([...making])
  if (!run) return
  for (let n = 1; ; n++) {
    try { const c = await cleanup(run); log(`Removed: ${c.accounts} accounts, ${c.leads} leads, ${c.clients} clients, ${c.people} Tracker people. Nothing left in ${c.checked} tables${c.unread.length ? ` (could not read: ${c.unread.join(', ')})` : ''}.`); return }
    catch (e) { if (n === 3) { failed = true; log(`NOT CLEAN: ${e.message}. The next run tries again after 2 hours.`); return } await new Promise(r => setTimeout(r, 2000 * n)) }
  }
})()
const abort = (why, code) => { if (!stopping) log(`Stopping: ${why}. Cleaning up first.`); end().finally(() => process.exit(code)) }
process.on('SIGINT', () => abort('Ctrl C', 130)); process.on('SIGTERM', () => abort('asked to stop', 143)); process.on('SIGBREAK', () => abort('asked to stop', 130))
process.on('uncaughtException', e => abort(scrub(e.message), 1)); process.on('unhandledRejection', e => { if (!stopping) abort(scrub(e?.message || e), 1) })
setTimeout(() => abort('it ran longer than 25 minutes', 1), LIMIT).unref()

try {
  for (const s of await sweep()) { log(s.error ? `Old run ${s.run}: ${s.error}` : `Old run ${s.run}: removed ${s.accounts} accounts`); if (s.error) failed = true }
  if (!opt.sweep) {
    run = newRun(); log(`Robot run ${run.id}${opt.dry ? ' (dry)' : ''}`)
    browser = await chromium.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
    // the walk first, then one job at a time: a job may need both windows
    for (const part of [walkToo && (() => walk(ctx, { kinds, pages, sizes, themes })), jobsToo && (async () => { for (const n of names) if (!stopping) await job(n) })]) {
      if (part && !stopping) await part().catch(e => { if (!stopping) { failed = true; log(`The robot itself broke: ${scrub(e.stack || e.message)}`) } })
    }
    if (!stopping) {
      if (walkToo) log('Skipped: admin (there is no test admin account), so admin pages were not checked.')
      problems.push(...await crashLines(run))
      const agent = await Promise.any(['empty', 'full', 'leader', 'va'].map(k => shared[k] || Promise.reject())).catch(() => null)
      const r = await report(run, problems, { dry: !!opt.dry, person: agent, log }), n = merge(problems).length
      if (n) failed = true
      log(`${n ? `${n} failures: ${r.filed.length} filed, ${r.known.length} already on the list` : 'No failures'} (${secs()})`)
    }
  }
} catch (e) { if (!stopping) { failed = true; log(`The robot itself broke: ${scrub(e.stack || e.message)}`) } }
await end()
await giveBack()
process.exit(failed ? 1 : 0)
