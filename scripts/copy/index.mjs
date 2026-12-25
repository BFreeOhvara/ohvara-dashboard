// P1259: the test copy of Ohvara. Everything heavy runs here, so testing can't slow down or take down the real one.
//   npm run copy                             is it awake, and does it still match live?
//   npm run copy -- same                     every difference between the two (stops with an error if there are any)
//   npm run copy -- practice <file> [undo]   try a database change: in, look, out, look. Nothing stays. Do this before any change goes live
//   npm run copy -- keep <file>              put a database change on the copy and leave it, for clicking through
//   npm run copy -- undo <file> [undo]       take a kept one off again with its undo file
//   npm run copy -- busy <what>              take the copy for a while before clicking through it; -- free when done. It's one small database
//   npm run copy -- functions [names]        put this folder's server functions on the copy (no names = all that live has; --open for a new one that needs no sign-in)
//   npm run copy -- portal                   build this folder's portal so it talks to the copy, in dist-copy
//   npm run copy -- caught [how many|clear]  the texts, calls, charges, emails and alerts it tried to send. None of them left
//   npm run copy -- madeup                   check every row of every table for a real phone number or email
//   npm run copy -- load                     ask more and more until it slows down, with one light eye on live
//   npm run copy -- look <kind> <page> ...    the one light look at live after a change went there (see look.mjs)
//   npm run copy -- reset                    make it match live again from scratch, with fresh made-up people (about 2 minutes)
// It lives on Supabase's free plan next to live. The plan allows two awake projects, and one that nobody uses for a week falls asleep.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { build, corner, shapeOf } from './build.mjs'
import { COPY, LIVE, change, cli, json, keys, onlyOnCopy, q } from './db.mjs'
import { putFunctions } from './functions.mjs'
import { same } from './same.mjs'
import { takeSwitches } from './switches.mjs'
import { free, holding, me, turn, whose } from './turn.mjs'

const here = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const [cmd = 'status', ...args] = process.argv.slice(2)
const some = (l, n = 25) => l.slice(0, n).map(x => `     ${x}`).join('\n') + (l.length > n ? `\n     and ${l.length - n} more` : '')

// A change as the copy should run it: its own address instead of live's, and without the file's own begin and commit.
function asked(file) {
  if (!file || !existsSync(file)) throw new Error(`Which file? ${file ? `There's no ${file}` : 'npm run copy -- practice supabase/migrations/400_p1300_name.sql'}`)
  const text = readFileSync(file, 'utf8')
  return { file: basename(file), hash: createHash('sha256').update(text.replace(/\r/g, '')).digest('hex').slice(0, 16), sql: text.replaceAll(LIVE, COPY).replace(/^[ \t]*(begin|commit)[ \t]*;[ \t]*\r?$/gim, '') }
}
const undoFor = file => { const n = /^(\d+)_/.exec(basename(file))?.[1], d = join(dirname(resolve(file)), '..', 'undo'); return n && existsSync(d) ? readdirSync(d).filter(f => f.startsWith(`${n}_`)).map(f => join(d, f))[0] : null }

async function practice(file, undo = undoFor(file || '')) {
  const a = asked(file), b = undo ? asked(undo) : null
  console.log(`Practising ${a.file} on the copy${b ? `, then taking it out with ${b.file}` : '. No undo file, so only going in is checked'}...`)
  const [{ practice: r }] = await change(`set statement_timeout = '160s'; select copy.practice(${q(a.sql)}, ${b ? q(b.sql) : 'null'})`)
  const bad = []
  if (r.failed) bad.push(`It broke while ${r.failed}: ${r.why}\n${some([r.where?.split('\n')[0] || ''])}`)
  else {
    console.log(`  In: ${r.ms} ms${r.undo_ms == null ? '' : `, out: ${r.undo_ms} ms`}. Live is held up for about that long.`)
    console.log(`  Tables, rules and functions changed: ${r.shape.length}${r.shape.length ? `\n${some(r.shape)}` : ''}`)
    console.log(`  Tables whose rows changed: ${r.rows.length}${r.rows.length ? `\n${some(r.rows)}` : ''}`)
    console.log(`  What people can see: ${r.asked} answers, ${r.answers.length} changed${r.answers.length ? `\n${some(r.answers, 40)}` : ''}`)
    if (r.undone) for (const [k, w] of [['shape', 'tables, rules or functions'], ['rows', 'tables of rows'], ['answers', 'answers']]) if (r.undone[k].length) bad.push(`The undo doesn't put everything back: ${r.undone[k].length} ${w}\n${some(r.undone[k])}`)
  }
  await change(`insert into copy.tried (file, hash, who, result) values (${q(a.file)}, ${q(a.hash)}, ${q(me())}, ${q(bad.length ? `failed: ${bad[0].split('\n')[0]}` : b ? 'passed' : 'passed, no undo')})`)
  if (bad.length) throw new Error(bad.join('\n'))
  console.log(`\nPassed. Read the lists above: is that everything it should change, and nothing else?`)
  if (!b) console.log('Write an undo file before this goes live.')
}

async function keep(file) {
  const a = asked(file)
  if (!(await change(`select count(*)::int as n from copy.tried where hash = ${q(a.hash)} and result like 'passed%'`))[0].n) throw new Error(`Practise ${a.file} first: npm run copy -- practice ${file}`)
  await change(`${a.sql}\n;insert into copy.tried (file, hash, who, result, kept) values (${q(a.file)}, ${q(a.hash)}, ${q(me())}, 'on the copy', true); select cron.alter_job(jobid, active => false) from cron.job where active; notify pgrst, 'reload schema'`)
  console.log(`${a.file} is on the copy and stays there. Anyone clicking through the copy sees it too.`)
}

async function undo(file, with_ = undoFor(file || '')) {
  const a = asked(file), b = asked(with_)
  const [{ n }] = await change(`${b.sql}\n;update copy.tried set kept = false where kept and hash = ${q(a.hash)}; notify pgrst, 'reload schema'; select count(*)::int as n from copy.tried where kept`)
  console.log(`${a.file} is off the copy. Still on it: ${n || 'nothing'}.`)
}

async function awake() {
  const s = json(await cli(['projects', 'list', '--output-format', 'json'])).projects.find(p => p.ref === COPY)?.status
  if (s === 'ACTIVE_HEALTHY') return true
  console.log(!s ? 'The copy is gone. Raven needs to know.' : `The copy is asleep (${s}). Wake it with the Supabase connector's restore_project, project_id ${COPY}, then wait until get_project says ACTIVE_HEALTHY. It takes a few minutes. Don't use live instead.`)
  process.exitCode = 1
  return false
}
const corners = async () => { await corner(); await change(`create or replace view copy.shape as ${here('./shape.sql')} select kind, name, def from shape; ${here('./lab.sql')} ${here('./proof.sql')}`) }
const madeup = async () => { const bad = await change('select * from copy.not_made_up() order by 1, 2 limit 60'); if (bad.length) throw new Error(`Not made up:\n${some(bad.map(b => `${b.place}: ${b.what} (${b.times})`), 60)}`); console.log('Every phone number and email in every table is made up.') }

const RUN = {
  async status() { if (!await awake()) return; const t = await whose(); if (t.who) console.log(`${t.who} is using it since ${t.since}: ${t.what}.`); const [a] = await change(`select (select filled_at from copy.about) as filled, (select count(*)::int from copy.caught) as caught, (select count(*)::int from profiles) as people, pg_size_pretty(pg_database_size(current_database())) as size`); console.log(`The copy is awake: ${a.people} made-up accounts, ${a.size} of 500 MB, ${a.caught} messages caught. Last filled ${new Date(a.filled).toLocaleString('en-US', { timeZone: 'America/Chicago' })} CT.`); await RUN.same() },
  async same() { const d = await same(); console.log(d.text); if (d.count) process.exitCode = 1 },
  practice: () => holding(`practising ${basename(args[0] || '')}`, () => practice(args[0], args[1])), keep: () => holding('putting a change on it', () => keep(args[0])), undo: () => holding('taking a change off', () => undo(args[0], args[1])),
  async busy() { await turn(args.join(' ') || 'clicking through'); console.log('The copy is yours for 10 minutes. Say it again to keep it longer, and `npm run copy -- free` when you are done.') },
  async free() { await free(); console.log('Given back.') },
  async functions() { console.log(`On the copy: ${(await putFunctions({ names: args.filter(a => a !== '--open'), open: args.includes('--open') })).join(', ')}`) },
  async portal() { const k = await keys(); const r = spawnSync('npx', ['vite', 'build', '--outDir', 'dist-copy', '--logLevel', 'warn'], { shell: true, stdio: 'inherit', env: { ...process.env, VITE_SUPABASE_URL: k.url, VITE_SUPABASE_ANON_KEY: k.anon } }); if (r.status) throw new Error('The build failed'); console.log('Built in dist-copy. To look at it: npx vite preview --outDir dist-copy --port 4199') },
  async caught() { if (args[0] === 'clear') { await change('delete from copy.caught'); return console.log('Cleared.') } const l = await change(`select to_char(at at time zone 'America/Chicago', 'Mon FMDD FMHH12:MI:SS AM') t, kind, sent_by, to_whom, left(said, 200) said from copy.caught order by id desc limit ${Number(args[0]) || 20}`); console.log(l.length ? l.map(r => `${r.t}  ${r.kind} from ${r.sent_by}${r.to_whom ? ` to ${r.to_whom}` : ''}: ${(r.said || '').replace(/\s+/g, ' ')}`).join('\n') : 'Nothing caught.') },
  madeup, corners,   // corners: put our own helpers on the copy again after changing them
  async switches() { await takeSwitches(await shapeOf(COPY)) },   // take live's switches again without a full reset
  async look() { const { look } = await import('./look.mjs'); if (await look(args[0], args.slice(1).filter(a => a !== '--phone'), { phone: args.includes('--phone') })) process.exitCode = 1 },
  async load() { const k = await keys(); onlyOnCopy('Load test', k.url, k.service); await holding('load test', async () => (await import('./load.mjs')).load()) },
  reset: () => holding('starting it fresh', async () => {
    const t = Date.now(), lap = w => console.log(`  ${w} (${Math.round((Date.now() - t) / 1000)} s)`)
    // other builders use the copy too: don't wipe it from under them
    if (!args.includes('--anyway') && (await change(`select to_regclass('public.profiles') is not null and to_regclass('copy.tried') is not null as up`))[0].up) {
      const [{ busy }] = await change(`select coalesce(jsonb_agg(x), '[]') as busy from (select who || ' left ' || file || ' on it' as x from copy.tried where kept and who <> ${q(me())} and at > now() - interval '12 hours' union all (select 'the robot is using it' from profiles where email like 'robot.%' and created_at > now() - interval '30 minutes' limit 1)) z`)
      if (busy.length) throw new Error(`Someone may be testing: ${busy.join(', ')}. Check with them first, or add --anyway.`)
    }
    const { fill, settings } = await import('./people.mjs'), rows = settings()
    const up = build({ say: lap }), up2 = up.then(stuck => { if (stuck.length) throw new Error(`Couldn't rebuild all of it:\n${some(stuck.map(s => `${s.err} <- ${s.sql}`))}`) }).then(corners)
    await Promise.all([up2.then(() => fill({ rows, say: lap })).then(async () => takeSwitches(await shapeOf(COPY), { say: lap })).then(madeup), up2.then(() => cli(['config', 'push', `--remote=${COPY}`, '--yes', '--workdir', 'scripts/copy'])), putFunctions({ from: 'live', ready: up2, say: lap })])
    console.log(`The copy is fresh, ${Math.round((Date.now() - t) / 1000)} seconds.`); await RUN.same()
  }),
}
try { if (!RUN[cmd]) throw new Error(`No such command: ${cmd}. The list is at the top of scripts/copy/index.mjs`); await RUN[cmd]() } catch (e) { console.error(`\n${e.message}`); if (e.asleep) await awake(); else if (/statement timeout|canceling statement|no answer after/i.test(e.message)) console.error('The copy is busy: someone else is testing on it. Nothing was left behind. Try again in a few minutes.'); process.exitCode = 1 }
process.exit()
