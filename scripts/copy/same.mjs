// P1259: does the copy still match live? Compares every table, column, rule, function, trigger, permission, timer and server function.
import { readFileSync } from 'node:fs'
import { COPY, LIVE, change, cli, json, read } from './db.mjs'
import { deployed } from './functions.mjs'
import { jobsOf } from './build.mjs'
import { switchesOf } from './switches.mjs'
import { FRONT } from './web.mjs'

const SHAPE = readFileSync(new URL('./shape.sql', import.meta.url), 'utf8')
// Functions come back as a fingerprint of their exact text: a space inside quotes can be the whole difference. Everything else comes in full,
// because the same rule can be written with other brackets.
const ask = ref => read(ref, `${SHAPE} select kind, name, case kind when 'function' then md5(replace(replace(replace(def, '${LIVE}', '<ref>'), '${COPY}', '<ref>'), chr(13), '')) else def end as def from shape`)

// ((a AND b) AND c) and (a AND b AND c) are the same rule: Postgres writes it either way depending on how it was typed. Brackets that change
// the meaning are kept.
export function flat(s) {
  const parts = []; let depth = 0, from = 0, quote = false
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "'") quote = !quote
    if (quote) continue
    if (s[i] === '(') { if (!depth++) { parts.push(s.slice(from, i)); from = i + 1 } } else if (s[i] === ')') { if (!--depth) { parts.push({ in: flat(s.slice(from, i)) }); from = i + 1 } }
  }
  parts.push(s.slice(from))
  const joins = w => { const t = parts.filter(p => typeof p === 'string').join(' ').match(/\b(AND|OR)\b/g) || []; return t.length > 0 && t.every(x => x === w) }
  return parts.map(p => typeof p === 'string' ? p : ['AND', 'OR'].some(w => joins(w) && top(p.in).length && top(p.in).every(x => x === w)) && !/^\s*(?:NOT|BETWEEN)/.test(p.in) ? p.in : `(${p.in})`).join('')
}
const top = s => { let d = 0, k = false, o = ''; for (const c of s) { if (c === "'") k = !k; if (!k && c === '(') d++; if (!d && !k) o += c; if (!k && c === ')') d-- } return /\bBETWEEN\b/.test(o) ? [] : o.match(/\b(AND|OR)\b/g) || [] }
const LOGIC = new Set(['constraint', 'policy', 'trigger', 'view', 'saved view', 'index'])
const plain = r => { const s = (r.def ?? '').replaceAll('\r', '').replaceAll(LIVE, '<ref>').replaceAll(COPY, '<ref>').replace(/\s+/g, ' ').replace(/::(\w+) AS \1\b/g, '::$1'); return LOGIC.has(r.kind) ? flat(s) : s }

export function compare(live, copy) {
  const L = new Map(live.map(r => [`${r.kind} ${r.name}`, plain(r)])), C = new Map(copy.map(r => [`${r.kind} ${r.name}`, plain(r)])), out = []
  for (const [k, v] of L) if (!C.has(k)) out.push(`only on live: ${k}`); else if (C.get(k) !== v) out.push(`different: ${k}`)
  for (const k of C.keys()) if (!L.has(k)) out.push(`only on the copy: ${k}`)
  return out.sort()
}

// Sign-in settings that differ on purpose: the copy can't use live's Google, Apple or "are you a person" keys, and its emails go to the caught list.
const MEANT = /^(api\.schemas|auth\.(captcha|external|hook)\.|db\.pooler\.)/

const settings = (ref, file = 'scripts/copy') => cli(['config', 'diff', `--remote=${ref}`, '--workdir', file, '--output-format', 'json']).then(json)

export async function same() {
  const [live, copy, jl, jc, fl, fc, forLive, forCopy, [own]] = await Promise.all([ask(LIVE), ask(COPY), jobsOf(LIVE), jobsOf(COPY), deployed(LIVE), deployed(COPY), settings(LIVE), settings(COPY),
    change(`select (select coalesce(jsonb_agg(jsonb_build_object('file', file, 'who', who, 't', to_char(at at time zone 'America/Chicago', 'Mon FMDD FMHH12:MI AM')) order by id), '[]') from copy.tried where kept) as kept,
      exists (select 1 from pg_trigger where tgname = 'hold_request' and tgenabled in ('O', 'A')) as web_calls_held, to_regprocedure('copy.hold_email(jsonb)') is not null and to_regprocedure('copy.hold_text(jsonb)') is not null as emails_held`)])
  if (live.length < 1000 || copy.length < 1000 || !jl.length || !fl.length) throw new Error("Couldn't read all of live or the copy, so this can't say whether they match")
  const [sl, sc] = await Promise.all([switchesOf(LIVE, live), switchesOf(COPY, copy)])
  const job = j => ({ kind: 'timer', name: j.jobname, def: `${j.schedule} | ${j.command}` }), fn = f => ({ kind: 'server function', name: f.name, def: String(f.open) })
  let out = [...compare(live, copy), ...compare(sl, sc), ...compare(jl.map(job), jc.map(job)), ...compare(fl.map(fn), fc.filter(f => f.name !== FRONT).map(fn))]
  // nobody can see from outside whose code a function runs, so putting one up from a branch leaves a note, and the note counts as a difference
  for (const k of own.kept) if (k.file.startsWith('server function ')) out.push(`a builder's own version: ${k.file} (${k.who}, ${k.t})`)
  for (const f of fl) { const c = fc.find(x => x.name === f.name); if (c && f.at > c.at) out.push(`live has a newer one: server function ${f.name}`) }
  for (const c of forLive.changes) if (!MEANT.test(c.path.join('.'))) out.push(`different: sign-in setting ${c.path.join('.')} (live ${JSON.stringify(c.remote)}, should be ${JSON.stringify(c.local)})`)
  out = shorter(out)
  // these keep the copy from reaching anyone, so they come first
  const unsafe = []
  if (!own.web_calls_held) unsafe.push("UNSAFE: the database's own web calls aren't caught. Fix: npm run copy -- corners")
  if (!own.emails_held) unsafe.push("UNSAFE: sign-in emails and codes aren't caught. Fix: npm run copy -- corners")
  for (const d of [forLive, forCopy]) if (d.scope?.missing?.length) unsafe.push(`Couldn't read these settings: ${d.scope.missing.join(', ')}`)
  for (const c of forCopy.changes) if (c.declared !== false) unsafe.push(`UNSAFE: the copy's own setting ${c.path.join('.')} is ${JSON.stringify(c.remote)}, not ${JSON.stringify(c.local)}. Fix: npm run copy -- settings`)
  out = [...unsafe, ...out]
  if (!out.length) return { count: 0, text: `The copy matches live: ${live.length} tables, columns, rules, functions and permissions, ${fl.length} server functions, every timer, switch and sign-in setting. Nothing it sends can leave.` }
  const files = own.kept.filter(k => !k.file.startsWith('server function '))
  return { count: out.length, text: `The copy and live differ in ${out.length} places:\n${out.slice(0, 40).map(x => `   ${x}`).join('\n')}${out.length > 40 ? `\n   and ${out.length - 40} more` : ''}${files.length ? `\nPut on the copy and left there: ${files.map(k => `${k.file} (${k.who}, ${k.t})`).join(', ')}` : ''}\nIf nobody is testing those on the copy right now, \`npm run copy -- reset\` makes it match again.` }
}

// A whole new table says so once, not again for each of its columns; a new function not again for who may run it.
export function shorter(out) {
  const whole = new Set(out.map(x => /^(only on [\w ]+): (?:table|function|view) (.+)$/.exec(x)).filter(Boolean).map(m => `${m[1]} ${m[2]}`))
  return out.filter(x => { const m = /^(only on [\w ]+): (column|constraint|grant|column grant|function grant|comment|policy|trigger|index|sequence) (.+)$/.exec(x); if (!m) return true; const n = m[3].replace(/^(public\.|pg_class |pg_proc |sequence )/, ''); return !whole.has(`${m[1]} ${m[2] === 'function grant' ? n : n.split('.')[0]}`) && ![...whole].some(w => ['index', 'sequence', 'grant'].includes(m[2]) && n.startsWith(w.slice(m[1].length + 1).split('(')[0] + '_')) })
}
