// P1285 — Admin › Agents › Our team is the Team Leaders' own page, and What's new: every row opens a page that exists, and who has it comes from the switches.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { WHATS_NEW, closedAt, dayWord, endLook, newLine, newSince, readLook, setClosed, startLook, whoHas } from './lib/whatsNew1285.js'
import { teamTabFor } from './lib/team1120.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const T = v => new Date(v).getTime()

// ── the list ──
test('every row is whole: its own id, a day since Dec 19, newest on top, a short name and one plain sentence', () => {
  assert.equal(new Set(WHATS_NEW.map(r => r.id)).size, WHATS_NEW.length)
  WHATS_NEW.forEach((r, i) => {
    const say = `${r.id}: `
    assert.match(r.at, /^20\d\d-\d\d-\d\dT\d\d:\d\d-0[56]:00$/, `${say}the time it went live, Central`)
    assert.ok(T(r.at) >= T('2026-12-19T00:00-06:00'), `${say}the list starts Dec 19`)
    if (i) assert.ok(T(r.at) <= T(WHATS_NEW[i - 1].at), `${say}add new rows on top`)
    assert.ok(r.name.length <= 34 && !/[.!]$/.test(r.name), `${say}a name, not a sentence`)
    assert.ok(/^[A-Z].*\.$/.test(r.text) && r.text.length <= 125, `${say}one sentence that ends`)
    assert.doesNotMatch(`${r.name} ${r.text}`, /[—–]|\bP\d{3,}|saint imperial|test team|switch|trust|seamless|robust|leverage/i, `${say}plain words, and never who has it`)
    assert.ok(Object.keys(r).every(k => ['id', 'at', 'has', 'to', 'see', 'name', 'text'].includes(k)), say)
  })
})
test('every row opens a sample page that exists', () => {
  const app = read('./template/TemplateApp.jsx'), own = [...app.matchAll(/path="([^"*]+)"/g)].map(m => m[1].replace(/:\w+\?/g, '?').replace(/:\w+/g, '[^/]+').replace(/\/\?/g, '(/[^/]+)?'))
  const va = [...read('./template/ful/paths.js').matchAll(/'\/fulfillment\/?([a-z-]*)/g)].map(m => `fulfillment${m[1] ? `/${m[1]}` : ''}`)
  for (const r of WHATS_NEW) {
    const path = r.to.split('?')[0].slice(1)
    assert.ok(r.to.startsWith('/') && (path === '' || [...own, ...va].some(p => new RegExp(`^${p}$`).test(path))), `${r.id}: ${r.to}`)
  }
})
test('who has it is a switch the server reads, never a name typed in here', () => {
  const dir = new URL('../supabase/migrations/', import.meta.url), last = readdirSync(dir).filter(f => /^\d+.*\.sql$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).filter(f => readFileSync(new URL(f, dir), 'utf8').includes('function public.admin_whats_new(')).at(-1)
  const sql = readFileSync(new URL(last, dir), 'utf8').split('function public.admin_whats_new(')[1].split('$$;')[0]
  const on = [...sql.matchAll(/^\s*\('(\w+)', /gm)].map(m => m[1]), all = [...sql.split("'all', jsonb_build_object(")[1].matchAll(/'(\w+)', coalesce/g)].map(m => m[1])
  assert.ok(on.length > 12 && all.length >= 4, last)
  // a later change can add names to it as it is (415): what it writes there counts too
  for (const f of readdirSync(dir)) for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/\('public\.admin_whats_new\(text\)', .*/g)) all.push(...[...m[0].matchAll(/''(\w+)'', s\./g)].map(x => x[1]))
  for (const r of WHATS_NEW) assert.ok(['everyone', 'vas', ...on, ...all].includes(r.has), `${r.id}: ${r.has} isn't in ${last}`)
})
test('who has it: everyone, the teams that have it, or nobody yet', () => {
  const teams = [{ id: 't', name: 'Robot Agency', test: true }, { id: 's', name: 'Our House', test: false }], d = { teams, on: { pay: ['t', 's'], forms: ['t'], news: [] }, all: { sheet: true, delete: false } }
  const who = has => whoHas({ has }, d)
  assert.deepEqual(who('everyone'), { all: true, names: ['Everyone'] }); assert.deepEqual(who('vas'), { all: true, names: ['Our VAs'] })
  assert.deepEqual(who('pay').names, ['Test team', 'Our House']); assert.deepEqual(who('forms').names, ['Test team'])
  assert.deepEqual(who('news').names, []); assert.deepEqual(who('delete').names, []); assert.equal(who('sheet').all, true)
  assert.deepEqual(whoHas({ has: 'forms' }, { ...d, on: { forms: ['t', 's'] } }).names, ['Test team', 'Our House'], 'a switch that changed shows by itself')
  assert.equal(whoHas({ has: 'pay' }, null), null, 'not read yet: nothing is guessed')
})
test('"3 new since Sunday": the day in words, and nothing when nothing is new', () => {
  const now = new Date('2026-12-30T15:00:00'), rows = [{ at: '2026-12-29T10:00:00' }, { at: '2026-12-28T10:00:00' }, { at: '2026-12-27T10:00:00' }, { at: '2026-12-19T10:00:00' }]
  assert.equal(newSince('2026-12-27T12:00:00', rows).length, 2); assert.equal(newSince(null, rows).length, 4)
  assert.equal(newLine(3, '2026-12-27T09:00:00', now, rows), '3 new since Sunday'); assert.equal(newLine(0, '2026-12-29T23:00:00', now, rows), 'Nothing new since yesterday')
  assert.equal(newLine(1, '2026-12-30T08:00:00', now, rows), '1 new since today'); assert.equal(newLine(2, '2026-12-20T08:00:00', now, rows), '2 new since Dec 20', 'a week back it is the date')
  assert.equal(newLine(4, null, now, rows), '4 new since Dec 19'); assert.equal(newLine(0, null, now, []), 'Nothing yet')
  assert.deepEqual(['2026-12-30T01:00:00', '2026-12-29T23:00:00', '2026-12-27T10:00:00'].map(v => dayWord(v, now)), ['Today', 'Yesterday', 'Dec 27'])
})

// ── closed by hand, and the way back ──
beforeEach(() => { for (const k of ['localStorage', 'sessionStorage']) { const m = new Map(); Object.defineProperty(globalThis, k, { configurable: true, value: { getItem: x => m.get(x) ?? null, setItem: (x, v) => m.set(x, String(v)), removeItem: x => m.delete(x) } }) } })
test('closing it is remembered by its newest row, and opening it forgets that', () => {
  assert.equal(closedAt(), null); setClosed('deals'); assert.equal(closedAt(), 'deals'); setClosed(null); assert.equal(closedAt(), null)
})
test('a row opens under /template and keeps the way back; only an admin address is a way back', () => {
  assert.equal(readLook(), null)
  // one that's further down its page, and one that isn't
  for (const r of [WHATS_NEW.find(x => x.see), WHATS_NEW.find(x => !x.see)]) {
    assert.equal(startLook('/admin/agents?tab=ours', r), `/template${r.to}`)
    const { see, ...rest } = readLook(); assert.deepEqual(rest, { back: '/admin/agents?tab=ours', name: r.name }); assert.equal(see || '', r.see || '')
  }
  endLook(); assert.equal(readLook(), null)
  for (const back of ['https://example.com/admin', '//example.com/admin', '/administrator', '/agent/team', 'javascript:alert(1)', '']) { sessionStorage.setItem('ohvara-look', JSON.stringify({ back, name: 'x' })); assert.equal(readLook(), null, back) }
  for (const back of ['/admin', '/admin/agents', '/preview/admin/agents?tab=ours']) { sessionStorage.setItem('ohvara-look', JSON.stringify({ back, name: 'x' })); assert.equal(readLook()?.back, back) }
  sessionStorage.setItem('ohvara-look', '{broken'); assert.equal(readLook(), null)
})

// ── one page, not two ──
test('the admin gets the leaders’ page itself, and only that page gets what is his', () => {
  const team = read('./template/Team1159.jsx'), ours = read('./adminshell/OurTeam1285.jsx')
  assert.equal(team.match(/<TeamBody /g).length, 2, 'the leader and the admin, the same body')
  assert.match(team.split('export function AdminTeam')[1].split('\n}')[0], /<TeamBody page=\{page\} phone=\{phone\} admin extra=\{extra\}/)
  assert.match(ours, /<AdminTeam phone=\{phone\} extra=\{extra\}/)
  for (const f of ['./adminshell/screens/Agents.jsx', './adminshell/m/AAgents.jsx']) assert.match(read(f), /<OurTeam /, `${f} shows it`)
  // everything that's his (adminTeamData, AdminTeam, the parts of a person's page) comes in from one file
  const files = ['./adminshell', './adminshell/screens', './adminshell/m', './template', './template/m', './template/screens', './pages'].flatMap(d => readdirSync(new URL(d, import.meta.url)).filter(f => /\.jsx?$/.test(f)).map(f => `${d}/${f}`))
  const by = re => files.filter(f => re.test(read(f)))
  assert.deepEqual(by(/adminTeamData\(/), ['./adminshell/OurTeam1285.jsx']); assert.deepEqual(by(/<AdminTeam\b/), ['./adminshell/OurTeam1285.jsx'])
  assert.deepEqual(by(/<PersonPay\b/), ['./adminshell/OurTeam1285.jsx'], 'pay, behind its reason, is on his page only')
})
test('for a leader nothing changed: no admin tools under Add, their own link, and the bell’s old addresses still land', () => {
  // the file draws icons, so its one function is run on its own
  const src = read('./template/addMenu1244.js'), addItems = new Function('FileUp', 'Mail', 'QrCode', 'UserPlus', `return ${src.slice(src.indexOf('export const addItems = ') + 24)}`)()
  const words = o => addItems({ steps: true, invite: true, waiting: 1, xcel: true, ...o }).map(i => i[1])
  assert.ok(words({}).includes('My sign-up link') && words({ file: true }).includes('Sign-up link') && !words({ file: true }).includes('My sign-up link'))
  assert.equal(words({ file: true }).length, words({}).length + 1, 'only he brings in Eterna’s file')
  assert.deepEqual(['ours', 'tracker', 'board', 'retention', 'recruiting'].map(q => teamTabFor(q).tab), ['recruit', 'agents', 'board', 'retention', 'recruit'])
})
test('he never takes a recruit call, and never gets a leader’s own assistant or link', () => {
  assert.match(read('./template/recruitCalls1211.js'), /admin: true, leader: false/)
  assert.match(read('./template/Team1159.jsx'), /admin && mine\.link \? \{ \.\.\.mine, link: \{ \.\.\.mine\.link, leader: false, asks: \[\] \} \}/)
  assert.match(read('./template/useAthena1224.js'), /!tab\.admin/); assert.match(read('./template/useAthena35.js'), /admin \? null/)
})
