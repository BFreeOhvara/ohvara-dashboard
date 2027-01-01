// P1239 — forms fill themselves: the form map, the practice pages, and the promises that must never break.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ASKED, FORMS, doneForThem, fillIn, formOf, formState, jobFor, myForms, needsLeader, okWords, orientationDay, planForms, readBack, settle } from './lib/forms1239.js'
import { formsText } from './lib/formsText1239.js'

const src = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const oks = (...k) => Object.fromEntries(k.map(x => [x, { v: formOf(x).v, at: '2026-12-26T00:00:00Z', off: null }]))
const person = (x = {}) => ({ id: 'p1', name: 'Ria Stone', npn: '20010099', step: 'signoff', agreed_at: '2026-12-20', states: ['TX', 'AZ', 'CO', 'FL', 'GA', 'MD', 'MI', 'NC', 'OH', 'PA'], carriers: [{ name: 'Americo', status: 'Completed' }], dates: {}, info: { first: 'Ria', last: 'Stone', email: 'ria@example.invalid', phone: '5125550144', state: 'Texas' },
  done: { academy_exam: { by: 'Nate Lead', at: '2026-12-26' }, crm: { by: 'Nate Lead', at: '2026-12-26' }, upline: { by: 'Nate Lead', at: '2026-12-26' } }, files: [{ id: 'f1', kind: 'Academy certificate', at: '2026-12-26' }, { id: 'f2', kind: 'NIPR receipt', at: '2026-12-26' }], forms: { oks: oks('orientation', 'state_proof'), facts: {}, jobs: {}, up: { name: 'Nate Lead', email: 'nate@example.invalid' } }, ...x })

test('every field on the map is on the practice page, word for word, and every page button and "done" word matches', () => {
  for (const f of FORMS.filter(x => x.who === 'bot')) {
    const page = src(`../public/practice-forms/${f.practice}.html`), body = f.tab ? page.slice(page.indexOf('<form id="nao"')) : page
    for (const x of f.fields) { assert.ok(body.includes(`>${x.label}<`), `${f.key}: ${x.label}`); for (const o of x.options || []) assert.ok(body.includes(`${o}`), `${f.key}: ${o}`) }
    assert.ok(body.includes(`>${f.button}</button>`)); assert.ok(body.includes(`data-done="${f.said}"`)); if (f.tab) assert.ok(page.includes(`>${f.tab}</button>`))
    // nothing required is missing from the map
    const need = [...body.matchAll(/<label for="([^"]+)">([^<]+)<\/label><(?:input|select) id="\1"[^>]*required/g)].map(m => m[2])
    assert.deepEqual(need.filter(l => !f.fields.some(x => x.label === l)), [], f.key)
    assert.match(page, /noindex/); assert.doesNotMatch(page, /https?:\/\//)
  }
  assert.doesNotMatch(src('../public/practice-forms/practice.js'), /fetch|XMLHttp|sendBeacon/)
})
test('a form that asks for a number, a birth date, a bank or a signature is never the bot’s', () => {
  for (const f of FORMS) { if (f.who === 'bot') assert.doesNotMatch(f.fields.map(x => x.label).join(' '), /social|ssn|birth|bank|routing|signature|licen[sc]e photo/i); if (f.who === 'you') assert.ok(!ASKED.includes(f.key) && f.link) }
})
test('no yes, no form; a no, a new version or an unshared page all stop it', () => {
  assert.deepEqual(planForms([person()], {}).map(x => x.form), ['orientation', 'state_proof'])
  const p = person(); assert.deepEqual(planForms([{ ...p, forms: { ...p.forms, oks: {} } }], {}), [])
  assert.deepEqual(planForms([{ ...p, forms: { ...p.forms, oks: { orientation: { v: 1, off: 'x' }, state_proof: { v: 99 } } } }], {}), [])
  assert.deepEqual(planForms([{ ...p, agreed_at: null }], {}), []); assert.deepEqual(planForms([{ ...p, out: 'left' }], {}), []); assert.deepEqual(planForms([{ ...p, agent_now: true }], {}), [])
})
test('no proof, no answer: it waits and says what for', () => {
  const s = (x, k = 'orientation') => formState(k, person(x), {})
  assert.match(s({ files: [] }).missing[0].text, /Academy certificate/); assert.equal(s({ npn: null }).missing[0].text, 'NPN')
  assert.deepEqual(s({ done: { ...person().done, crm: { by: 'Ria (their page)' } } }).asks.map(a => a.k), ['dialpad'])
  assert.deepEqual(s({ carriers: [] }).asks.map(a => a.k), ['contracts']); assert.deepEqual(s({ carriers: [{ name: 'X', status: 'Rejected' }] }).asks.map(a => a.k), ['contracts'])
  assert.match(s({ states: ['TX'] }, 'state_proof').missing[0].text, /10 states on file, 1 so far/)
  assert.ok(s({ forms: { ...person().forms, up: null } }).missing.some(m => /handling/.test(m.text)))
  assert.equal(fillIn('orientation', person(), {}).answers.find(a => a.k === 'phone').value, '(512) 555-0144')
})
test('the leader’s own form asks every line, and a line is asked again when what it stands on changes', () => {
  const p = person({ done: { academy_exam: { by: 'Nate Lead' } }, forms: { ...person().forms, oks: oks('upline') } }), s = formState('upline', p, {})
  assert.equal(s.asks.length, 9); assert.equal(s.asks[0].k, 'details')
  const facts = Object.fromEntries(s.asks.map(a => [`up_${a.k}`, { v: 'Yes', saw: a.saw }])), q = { ...p, forms: { ...p.forms, facts } }
  assert.equal(formState('upline', q, {}).state, 'ready'); assert.deepEqual(formState('upline', { ...q, info: { ...q.info, email: 'new@example.invalid' } }, {}).asks.map(a => a.k), ['details'])
  assert.equal(needsLeader([p], {})[0].kind, 'ask')
})
test('in the evening the door’s clock is a day ahead of the leader’s, and it’s still the same certificate (P1300)', () => {
  const at = '2027-01-01T05:09:00Z', day = n => new Date(Date.parse(at) + n * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const p = person({ done: { academy_exam: { by: 'Nate Lead' } }, files: [{ id: 'f1', kind: 'Academy certificate', at }], forms: { ...person().forms, oks: oks('upline') } })
  const facts = Object.fromEntries(formState('upline', p, {}).asks.map(a => [`up_${a.k}`, { v: 'Yes', saw: a.saw }]))
  const said = n => formState('upline', { ...p, forms: { ...p.forms, facts: { ...facts, up_academy: { v: 'Yes', saw: `Certificate on file, ${day(n)}` } } } }, {})
  for (const n of [-1, 0, 1]) assert.equal(said(n).state, 'ready', day(n))
  assert.deepEqual(said(-3).asks.map(a => a.k), ['academy'])
})
test('the page is read back before anyone sees it', () => {
  const a = fillIn('orientation', person(), {}).answers, good = a.map(x => ({ field: x.label, value: x.how === 'file' ? 'certificate.pdf' : x.value }))
  assert.deepEqual(readBack(a, good, '2026-12-27'), []); assert.deepEqual(readBack(a, good.map(x => (x.field === 'NPN' ? { ...x, value: '20010098' } : x)), '2026-12-27'), ['NPN']); assert.equal(readBack(a, null, '2026-12-27').length, a.length)
  assert.deepEqual(readBack([{ k: 'd', label: 'Date', how: 'date', value: 'today' }], [{ field: 'Date', value: '12/27/2026' }], '2026-12-27'), [])
  assert.deepEqual(readBack([{ label: 'S', how: 'tick', value: ['Ohio', 'Texas'] }], [{ field: 'S', value: 'Texas, Ohio, Utah' }], ''), ['S'])
})
test('sent is only sent when the page said so; anything unclear goes to a person', () => {
  const j = { form: 'orientation', status: 'sending', tries: 1, pic: 'x' }
  assert.equal(settle(j, { did: 'sent', said: 'You are registered!' }, {}).to, 'sent'); assert.equal(settle(j, { did: 'sent', said: 'Something went wrong' }, {}).unsure, true)
  assert.equal(settle(j, { did: 'failed' }, {}).unsure, true); assert.equal(settle(j, { did: 'failed', pressed: false }, {}).unsure, undefined)
  const f = { ...j, status: 'filling', answers: [] }
  assert.equal(settle(f, { did: 'filled', read: [] }, { auto: true }).to, 'send'); assert.equal(settle({ ...f, pic: null }, { did: 'filled' }, { auto: true }).to, 'check'); assert.equal(settle({ ...f, form: 'upline' }, { did: 'filled' }, { auto: true }).to, 'check')
  assert.equal(settle({ ...f, status: 'check' }, { did: 'sent' }, {}), null)
})
test('orientation starts the next Monday whose 9 AM Eastern hasn’t passed', () => {
  assert.equal(orientationDay(new Date('2026-12-28T13:30:00Z'), 'America/New_York'), '2026-12-28T15:00'); assert.equal(orientationDay(new Date('2026-12-28T14:30:00Z'), 'America/New_York'), '2027-01-04T15:00'); assert.equal(orientationDay(new Date('2026-12-27T18:00:00Z'), 'America/Los_Angeles'), '2026-12-28T12:00')
})
test('a practice job never names a real page', () => {
  const job = { id: 'j', form: 'state_proof', practice: true, status: 'filling', answers: fillIn('state_proof', person(), {}).answers }
  assert.doesNotMatch(JSON.stringify(jobFor(job, { base: 'https://portal.ohvara.com', today: '2026-12-27', links: { p1: 'x' }, pic: 'y' })), /eternaops/)
  assert.match(jobFor({ ...job, practice: false }, { base: '', today: '2026-12-27' }).open, /^https:\/\/signoff\.eternaops\.com\//)
})
test('the agent’s page: who said what, and a step that’s ours now', () => {
  const me = { ...person(), done: {}, forms: { on: true, oks: { ...oks('upline', 'state_proof'), vtr: { v: 1, off: 'x' } }, sent: { upline: { at: '2026-12-27' } }, going: [] } }
  assert.deepEqual(myForms(me).map(f => f.state), ['ask', 'no', 'sent', 'ask', 'yes'])
  assert.deepEqual(doneForThem(me, 'state_proof', {}).needs, []); assert.match(doneForThem({ ...me, files: [] }, 'state_proof', {}).needs.join(), /NIPR/); assert.equal(doneForThem(me, 'orientation', {}), null); assert.equal(doneForThem(me, 'upline', {}), null)
  assert.match(okWords('Saint Imperial', ['vtr']), /VTR request \(to VTR/)
})
test('the bot’s words: the key is a secret, one press, no sign-ins', () => {
  const t = formsText('https://x.invalid'); assert.match(t, /OHVARA_FORMS_KEY/); assert.match(t, /never press the button/); assert.match(t, /once and only once/); assert.match(t, /Never sign in/); assert.doesNotMatch(t, /fdoor_[0-9a-f]/)
})
