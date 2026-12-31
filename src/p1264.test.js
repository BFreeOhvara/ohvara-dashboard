// P1264 — people who share a phone stay two people, and joining two rows never loses anything. What the database really does with every case is in
// supabase/tests/p1264_one_phone.sql (npm run test:sql) and scripts/p1264-fuzz.mjs; here: nothing new is forgotten, and what the pages do with it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { teamPeople } from './lib/team1244.js'
import { buildRows } from './lib/tracker1223.js'
import { handle } from '../supabase/functions/recruit-path/core.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r/g, ''), dir = new URL('../supabase/migrations/', import.meta.url)
const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(new URL(f, dir), 'utf8').replace(/--[^\n]*/g, ''))
const REF = /references\s+(?:public\.)?team_people\b/i

test('every table that points at a person comes along when two rows are joined', () => {
  const points = new Set()
  for (const t of files) {
    for (const m of t.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z0-9_]+)\s*\(([\s\S]*?)\n\s*\)\s*;/gi)) if (REF.test(m[2])) points.add(m[1].toLowerCase())
    for (const m of t.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:public\.)?([a-z0-9_]+)([^;]*);/gi)) if (REF.test(m[2])) points.add(m[1].toLowerCase())
    for (const m of t.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?([a-z0-9_]+)/gi)) points.delete(m[1].toLowerCase())
  }
  assert.ok(points.size >= 14, 'the migrations were read')
  // the newest join, anything a later migration adds to it, and what it hands to pay_person_joined (P1286: only pay's own functions touch pay)
  const from = files.findLastIndex(t => /create (or replace )?function public\.team_people_merge\(/i.test(t))
  const join = files.slice(from).filter(t => /team_people_merge|function public\.pay_person_joined\(/.test(t)).map((t, i) => (i ? t : /create (?:or replace )?function public\.team_people_merge\([\s\S]*?as \$\$([\s\S]*?)\$\$/i.exec(t)[1])).join('\n')
  assert.match(join, /perform (public\.)?pay_person_joined\(/, 'the join calls it')
  const left = [...points].filter(t => !new RegExp(`\\b(update|delete from|insert into) (public\\.)?${t}\\b`).test(join))
  assert.deepEqual(left, [], `\n${left.join(', ')} points at a person, and joining two rows would delete it.\nMove it in team_people_merge, and add a row for it in supabase/tests/p1264_one_phone.sql`)
})

const person = (id, name, more = {}) => ({ id, name, step: 'studying', step_at: new Date().toISOString(), dates: {}, done: {}, carriers: [], training: [], log: [], confirmed_at: new Date().toISOString(), ...more })
const wa = (key, name, more = {}) => ({ sender_key: key, wa_name: name, real_name: null, named: false, name, agent_id: null, month: { ap: 300, deals: 1 }, all: { ap: 300, deals: 1 }, ...more })
const page = ({ people, ...x }) => teamPeople({ rows: buildRows(people, {}), ...x })
const asked = l => l.flatMap(p => p.same.map(q => [p.name, q.name, q.why, !!q.two]))

test('a couple on one phone: the WhatsApp number shows on the row that has it, and a leader is asked', () => {
  const l = page({ people: [person('p1', 'Ann Smith', { phone: '+12145550100' }), person('p2', 'Bob Smith', { sender_keys: ['+12145550100'] })], roster: [wa('+12145550100', 'B', { real_name: 'Bob Smith' })] })
  assert.deepEqual(l.map(p => [p.name, p.ap]).sort(), [['Ann Smith', 0], ['Bob Smith', 300]])
  assert.deepEqual(asked(l), [['Bob Smith', 'Ann Smith', 'Same phone number', false]])
})
test('two rows with one phone are always asked about, also when only one number says so, and never after a no', () => {
  const agent = { agent_id: 'a1', name: 'Bob Smith', month: { sales: 0, ap: 0 }, all: { sales: 0, ap: 0 }, status: 'offline' }
  const l = m => page({ agents: [agent], people: [person('p1', 'Ann Smith', { phone: '(214) 555-0100', ...m }), person('p2', 'Bob Smith', { agent_id: 'a1', phone: '+12145550199' })], roster: [wa('+12145550100', 'B', { agent_id: 'a1' })] })
  assert.deepEqual(asked(l()), [['Ann Smith', 'Bob Smith', 'Same phone number', false]]); assert.deepEqual(asked(l({ not_same: ['p2'] })), [])
  assert.deepEqual(l({ sender_keys: ['+12145550100'] }).map(p => [p.name, p.numbers.length]).sort(), [['Ann Smith', 0], ['Bob Smith', 1]])   // the deals show once, where they count
  assert.deepEqual(asked(page({ people: [person('p1', 'Jordan Lopez', { phone: '2145550100' }), person('p2', 'Jordan Quill', { phone: '+12145550100' })] })), [['Jordan Quill', 'Jordan Lopez', 'Same phone number', false]])
})
test('when each has a portal, the leader is told what happens to them before saying yes', () => {
  const link = { path_link: { email: 'x@example.com' } }
  assert.deepEqual(asked(page({ people: [person('p1', 'Kai Moss', { phone: '2145550100', ...link }), person('p2', 'Kai Moss', { phone: '2145550100', ...link })] })), [['Kai Moss', 'Kai Moss', 'Same phone number', true]])
  assert.match(read('./template/Person1244.jsx'), /q\.two \? ' They each have a portal: the one used last stays, with the answers and files from both\.' : ''/)
})
test('a sign-in whose portal is under another email is told so, and can still delete itself', () => {
  const t = read('./pages/RecruitPortal.jsx'), i = t.indexOf('if (d.me.none) return <Gate')
  assert.ok(i > 0 && t.slice(i, i + 900).includes('{deleteIt}</Gate>'), 'the page says it, with Delete my account'); assert.match(t, /if \(!d \|\| d\.me\.out \|\| d\.me\.none\) return null/)
  assert.match(read('./pages/PathLink.jsx'), /d\.me\.none \? null : d\.me/)   // and a working link still opens the portal there is
  // deleting there takes this sign-in and what came from it, and the box says so; the words about losing everything are for the portal itself
  assert.match(t, /<DeleteMe .*other=\{d\?\.me\.short \|\| d\?\.me\.ask \? 'new' : d\?\.me\.none\} onDelete/) // P1278: an account that never had a portal has its own words
  const box = read('./template/RecruitParts1246.jsx'), a = box.indexOf(': other ? <><div><b>What goes away</b>'), b = box.indexOf('</>\n      : <>', a), other = box.slice(a, b)
  assert.ok(a > 0 && b > a); assert.ok(box.includes("data-delete-me={other === 'new' ? 'new' : other ? 'other' : 'all'}")); assert.match(other, /This sign-in and every link we emailed it/); assert.match(other, /sign in with your other email and delete your account there/); assert.doesNotMatch(other, /Your phone, email|as someone who left/)
  assert.ok(box.indexOf('data-delete-word') > b, 'both ask to type DELETE')
})
test('a link of the portal that went into the other says so, whom to ask, and mails a new one', () => {
  assert.match(read('./pages/PathLink.jsx'), /if \(got\.state !== 'good'\) return <OldLink moved=\{got\.state === 'moved' && got\.leader\} onAgain=/)
  const t = read('./template/Recruit1246.jsx'), i = t.indexOf('  if (moved) return <Gate kind="moved"'), page = t.slice(i, t.indexOf('</Gate>', i))
  assert.ok(i > 0); assert.match(page, /You have one portal now/); assert.match(page, /Ask \{moved\}/); assert.match(page, /onClick=\{again\} data-old-link/); assert.doesNotMatch(page, /\bemail\}/)
})
test('deleting an account that was two takes both sign-ins, and trouble with the second one doesn’t stop it', async () => {
  const did = [], d = also => ({ user: async () => ({ id: 'me' }), over: async () => false, log: m => did.push(m), removeFiles: async () => {}, account: { remove: async id => { if (id === 'broken') throw new Error('no'); did.push(id) } }, admin: async fn => (fn === 'recruit_delete' ? { ok: true, also } : []) })
  assert.equal((await handle(d(['other', 'broken']), { action: 'delete', confirm: 'DELETE' })).status, 200); assert.deepEqual(did, ['me', 'other', 'delete other login: no'])
  did.length = 0; assert.equal((await handle(d(undefined), { action: 'delete', confirm: 'DELETE' })).status, 200); assert.deepEqual(did, ['me'])
})
