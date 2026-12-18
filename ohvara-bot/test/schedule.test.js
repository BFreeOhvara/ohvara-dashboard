// P1199: when the leaderboard posts are due (fake clock, Central time, DST), the windows they cover, how they look.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueReports, windowOf, local, utcOf, reportEmbed, unnamedText, stillUnnamedText, rosterEmbed, numberText, BRAND } from '../src/schedule.js'

const ct = s => Date.parse(s)   // pass explicit offsets: -06:00 (CST) / -05:00 (CDT)
const kinds = r => r.map(x => x.kind)

test('daily: not before 9 PM CT, due at 9 PM, once per day', () => {
  assert.deepEqual(dueReports(ct('2026-12-17T20:59:00-06:00')), [])                       // Thu 8:59 PM
  const r = dueReports(ct('2026-12-17T21:00:00-06:00'))
  assert.deepEqual(kinds(r), ['daily'])
  assert.equal(r[0].date, '2026-12-17')
  assert.equal(r[0].from, ct('2026-12-17T00:00:00-06:00'))
  assert.equal(r[0].to, ct('2026-12-18T00:00:00-06:00'))
  assert.deepEqual(dueReports(ct('2026-12-17T21:01:00-06:00'), { daily: '2026-12-17' }), [], 'already posted today')
  assert.deepEqual(kinds(dueReports(ct('2026-12-17T23:59:00-06:00'), { daily: '2026-12-16' })), ['daily'], 'late start still posts before midnight')
  assert.deepEqual(dueReports(ct('2026-12-18T00:30:00-06:00'), { daily: '2026-12-16' }), [], 'a missed day is not posted the next morning')
})

test('9 PM CT is 03:00 UTC the next day (the server clock is UTC)', () => {
  assert.deepEqual(kinds(dueReports(Date.parse('2026-12-18T03:00:00Z'))), ['daily'])
  assert.equal(dueReports(Date.parse('2026-12-18T03:00:00Z'))[0].date, '2026-12-17')
  assert.deepEqual(dueReports(Date.parse('2026-12-18T02:59:00Z')), [])
})

test('weekly on Sunday: Mon–Sun window, plus the week before', () => {
  const r = dueReports(ct('2026-12-20T21:00:00-06:00'))                                    // Sun Dec 20
  assert.deepEqual(kinds(r), ['daily', 'weekly'])
  const w = r[1]
  assert.equal(w.from, ct('2026-12-14T00:00:00-06:00'))
  assert.equal(w.to, ct('2026-12-21T00:00:00-06:00'))
  assert.equal(w.prev.from, ct('2026-12-07T00:00:00-06:00'))
  assert.equal(w.prev.to, ct('2026-12-14T00:00:00-06:00'))
  assert.deepEqual(kinds(dueReports(ct('2026-12-19T21:00:00-06:00'))), ['daily'], 'not on Saturday')
})

test('monthly on the last day only (30, 31, Feb 28, leap Feb 29)', () => {
  assert.deepEqual(kinds(dueReports(ct('2026-12-31T21:00:00-06:00'))), ['daily', 'monthly'])
  const m = dueReports(ct('2026-12-31T21:00:00-06:00'))[1]
  assert.equal(m.from, ct('2026-12-01T00:00:00-06:00'))
  assert.equal(m.to, ct('2027-01-01T00:00:00-06:00'))
  assert.deepEqual(kinds(dueReports(ct('2026-12-30T21:00:00-06:00'))), ['daily'])
  assert.deepEqual(kinds(dueReports(ct('2026-11-30T21:00:00-06:00'))), ['daily', 'monthly'])
  assert.deepEqual(kinds(dueReports(ct('2027-02-28T21:00:00-06:00'))), ['daily', 'weekly', 'monthly'], 'Sun Feb 28 2027: all three')
  assert.deepEqual(kinds(dueReports(ct('2028-02-28T21:00:00-06:00'))), ['daily'], 'leap year: Feb 28 is not the last day')
  assert.deepEqual(kinds(dueReports(ct('2028-02-29T21:00:00-06:00'))), ['daily', 'monthly'])
  const done = { daily: '2026-12-31', monthly: '2026-12-31' }
  assert.deepEqual(dueReports(ct('2026-12-31T22:00:00-06:00'), done), [], 'once')
})

test('daylight saving: windows start at local midnight', () => {
  // DST starts Sun Mar 8 2026 (2 AM → 3 AM): that day is 23 hours
  const d = windowOf('daily', ct('2026-03-08T21:00:00-05:00'))
  assert.equal(d.from, ct('2026-03-08T00:00:00-06:00'))
  assert.equal(d.to, ct('2026-03-09T00:00:00-05:00'))
  assert.equal((d.to - d.from) / 3600000, 23)
  assert.deepEqual(kinds(dueReports(ct('2026-03-08T21:00:00-05:00'))), ['daily', 'weekly'])
  assert.deepEqual(dueReports(ct('2026-03-08T20:59:00-05:00')), [])
  // DST ends Sun Nov 1 2026: 25 hours
  const n = windowOf('daily', ct('2026-11-01T12:00:00-06:00'))
  assert.equal((n.to - n.from) / 3600000, 25)
  assert.equal(utcOf(2026, 7, 4, 21, 0), ct('2026-07-04T21:00:00-05:00'))
  assert.equal(local(ct('2026-07-04T21:00:00-05:00')).h, 21)
})

test('BOARD_TIME moves the time (one place)', async () => {
  process.env.BOARD_TIME = '20:30'
  const { REPORTS: R } = await import('../src/schedule.js?t=' + Date.now())
  delete process.env.BOARD_TIME
  assert.equal(R.at, '20:30')
  assert.deepEqual(kinds(dueReports(ct('2026-12-17T20:30:00-06:00'), {}, R)), ['daily'])
})

const board = {
  team: 'Saint Imperial',
  rows: [{ rank: 1, name: 'Roos S.', ap: 3240, deals: 2 }, { rank: 2, name: 'Unnamed (•••-4321)', ap: 1440, deals: 1, unnamed: true },
    { rank: 3, name: 'Ben A.', ap: 900, deals: 1 }, { rank: 4, name: 'Dee R.', ap: 600, deals: 1 }],
  total: { ap: 6180, deals: 5, people: 4 },
}

test('daily embed: ranks, AP, deals, team total, top closer, brand', () => {
  const w = windowOf('daily', ct('2026-12-18T21:00:00-06:00'))
  const e = reportEmbed({ kind: 'daily', board, ...w, now: ct('2026-12-18T21:00:00-06:00') })
  assert.equal(e.title, '🏆 Daily leaderboard · Friday, Dec 18')
  assert.match(e.description, /^🥇 \*\*Roos S\.\*\* · \$3,240 AP · 2 deals$/m)
  assert.match(e.description, /^🥈 \*\*Unnamed \(•••-4321\)\*\* · \$1,440 AP · 1 deal$/m)
  assert.match(e.description, /^\*\*4\.\*\* \*\*Dee R\.\*\*/m)
  assert.match(e.description, /\*\*Team total:\*\* \$6,180 AP · 5 deals/)
  assert.match(e.description, /👑 Top closer today: \*\*Roos S\.\*\*/)
  assert.equal(e.color, 0xB57962)
  assert.equal(e.thumbnail.url, BRAND.logo)
  assert.equal(e.footer.icon_url, BRAND.avatar)
  assert.doesNotMatch(e.footer.text, /So far/)
})

test('weekly embed: dates Mon–Sun and change on last week', () => {
  const w = windowOf('weekly', ct('2026-12-20T21:00:00-06:00'))
  const up = reportEmbed({ kind: 'weekly', board, prev: { total: { ap: 5000 } }, ...w })
  assert.equal(up.title, '🏆 Weekly leaderboard · Dec 14 – Dec 20')
  assert.match(up.description, /📈 Up \$1,180 AP on last week \(\+24%\)/)
  const down = reportEmbed({ kind: 'weekly', board, prev: { total: { ap: 8000 } }, ...w })
  assert.match(down.description, /📉 Down \$1,820 AP on last week \(−23%\)/)
  const first = reportEmbed({ kind: 'weekly', board, prev: { total: { ap: 0 } }, ...w })
  assert.match(first.description, /📈 Up \$6,180 AP on last week \(\$0\)/)
  assert.doesNotMatch(up.description, /Top closer/)
})

test('monthly embed: month name, top closer of the month; preview says so far', () => {
  const w = windowOf('monthly', ct('2026-12-31T21:00:00-06:00'))
  const e = reportEmbed({ kind: 'monthly', board, ...w, preview: true, now: ct('2026-12-10T15:04:00-06:00') })
  assert.equal(e.title, '🏆 Monthly leaderboard · December 2026')
  assert.match(e.description, /👑 Top closer of the month: \*\*Roos S\.\*\*/)
  assert.match(e.footer.text, /^So far, as of Dec 10, 3:04 PM CT/)
  const empty = reportEmbed({ kind: 'daily', board: { rows: [], total: { ap: 0, deals: 0 } }, ...w })
  assert.match(empty.description, /No approved deals yet/)
  assert.doesNotMatch(empty.description, /Top closer/)
})

test('leaders texts: unnamed alert, still-unnamed line, roster', () => {
  assert.equal(unnamedText({ ends: '1234', ap: 1440, carrier: 'Mutual of Omaha' }),
    '🆕 **New deal from an unnamed number** (•••) •••-1234 — $1,440 AP · Mutual of Omaha. Who is this?')
  assert.equal(numberText(null), '(hidden number)')
  const people = [
    { sender_key: '+15125551234', ends: '1234', named: false, agent: null, deals: 2, deals_month: 2, wa_name: 'Kay' },
    { sender_key: '+15125555678', ends: '5678', named: true, real_name: 'John Smith', named_via: 'self', deals: 3, deals_month: 1 },
    { sender_key: '+15125550000', ends: '0000', named: true, real_name: 'Ana Ruiz', named_via: 'leader', named_by_name: 'Nate', deals: 1, deals_month: 0 },
    { sender_key: '+15125551111', ends: '1111', named: false, agent: 'Ben Agent', deals: 4, deals_month: 4 },
    { sender_key: '+15125552222', ends: '2222', named: false, agent: null, deals: 0, deals_month: 0 },
  ]
  const line = stillUnnamedText(people, 'https://x/name')
  assert.match(line, /^⏰ \*\*Still no name:\*\* \(•••\) •••-1234 \(2 deals\)\./)
  assert.doesNotMatch(line, /2222|1111/, 'no deals or an agent: not listed')
  assert.equal(stillUnnamedText(people.slice(1), 'x'), null)
  const r = rosterEmbed(people, 'https://x/name').description
  assert.match(r, /\*\*Needs a name \(1\)\*\*\n• \*\*Unnamed \(WhatsApp: Kay\)\*\* · …1234 · 2 deals this month · no name yet/)
  assert.match(r, /• \*\*John Smith\*\* · …5678 · 1 deal this month · named by self/)
  assert.match(r, /• \*\*Ana Ruiz\*\* · …0000 · 0 deals this month · named by Nate/)
  assert.match(r, /• \*\*Ben Agent\*\* · …1111 · 4 deals this month · Ohvara agent/)
  assert.doesNotMatch(r, /\+1512/, 'never the whole number')
})
