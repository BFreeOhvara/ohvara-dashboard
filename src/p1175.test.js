// P1175 — the Overview chart shows from day one: under 2 finished weeks, this week by day (days ahead at 0).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finishedWeeks, chartMode, dayRows, sampleWeeks } from './template/campaignWeek1166.js'

const wk = (week, texts = 0) => ({ week, texts, dials: 0, hot: 0, booked: 0, replies: 0 })

test('a brand-new account charts this week by day, flat at 0 with every day labelled', () => {
  const weeks = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'].map(w => wk(w))
  assert.equal(finishedWeeks(weeks), 0)
  assert.equal(chartMode(weeks), 'days')
  assert.equal(chartMode([]), 'days')
  const rows = dayRows([])
  assert.deepEqual(rows.map(r => r.name), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  assert.ok(rows.every(r => r.texts === 0 && r.dials === 0 && r.hot === 0 && r.booked === 0))
})

test('one finished week is still by day; two finished weeks switch to by week', () => {
  assert.equal(chartMode([wk('2026-11-30'), wk('2026-12-07', 40), wk('2026-12-14', 5)]), 'days')
  assert.equal(finishedWeeks([wk('2026-11-23'), wk('2026-11-30', 12), wk('2026-12-07'), wk('2026-12-14')]), 2)
  assert.equal(chartMode([wk('2026-11-23'), wk('2026-11-30', 12), wk('2026-12-07'), wk('2026-12-14')]), 'weeks')
  assert.equal(chartMode(sampleWeeks(new Date(2026, 11, 14))), 'weeks')
})

test('days so far keep their numbers; days ahead are 0 so the line drops and runs flat', () => {
  const days = ['14', '15', '16', '17', '18', '19', '20'].map((d, i) => ({ day: `2026-12-${d}`, ahead: i > 1, texts: 30 + i, dials: 9, hot: 1, booked: 0 }))
  const rows = dayRows(days)
  assert.deepEqual(rows.map(r => r.texts), [30, 31, 0, 0, 0, 0, 0])
  assert.equal(rows[0].full, 'Mon, Dec 14')
})
