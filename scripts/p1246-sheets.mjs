// Contact sheets from p1246-pics' shots. node scripts/p1246-sheets.mjs <shotsDir> <outDir> [names]
import { chromium } from 'playwright'
import { readFileSync, mkdirSync } from 'node:fs'
const [, , IN, OUT, only] = process.argv; mkdirSync(OUT, { recursive: true })
const S = { // name: [columns, width of one, [[shot, caption]...]]
  '8-right-order-computer': [2, 760, [['start-d-light', 'Day 1: the chapter, and the test can be booked'], ['form-d-dark', 'Waiting for the leader’s form'], ['train-d-light', 'Orientation waits for that form'], ['pay-d-dark', 'The license is a second payment'], ['mineform-d-light', 'The leader’s own step'], ['vtr-d-dark', 'VTR’s form, ready to copy']]],
  '9-right-order-phone': [5, 300, [['start-m-light', 'Day 1'], ['booked-m-dark', 'Test booked, course goes on'], ['bookit-m-light', 'Book the test early'], ['pay-m-dark', 'The second payment'], ['join-m-light', 'Join the team'], ['train-m-dark', 'Training'], ['form-m-light', 'The leader’s turn'], ['nonpn-m-dark', 'Licensed, no NPN yet'], ['mineform-m-light', 'The leader’s own step'], ['vtr-m-dark', 'VTR’s form']]],
  '1-first-day-computer': [2, 760, [['first-d-light', 'The first time in'], ['start-d-light', 'Day 1'], ['first-d-dark', 'Dark'], ['start-d-dark', 'Dark']]],
  '2-today-computer': [2, 760, [['day5-d-light', 'Day 5'], ['back-d-light', 'Back from the course'], ['behind-d-light', 'Two days behind'], ['chapters-d-light', 'All 12 chapters done'], ['practice-d-light', 'Between the course and the test'], ['license-d-light', 'Waiting on the license']]],
  '3-today-computer-dark': [2, 760, [['day5-d-dark', 'Day 5'], ['back-d-dark', 'Back from the course'], ['behind-d-dark', 'Two days behind'], ['license-d-dark', 'Waiting on the license']]],
  '4-steps-info-team-computer': [2, 760, [['steps-d-light', 'My steps'], ['early-d-dark', 'Two that can start early'], ['mine-d-light', 'My info'], ['team-d-light', 'My team'], ['info-d-dark', 'Casey filling it in with Marcus'], ['share-d-light', 'Casey can’t agree for Marcus']]],
  '5-phone': [5, 300, [['first-m-light', 'The first time in'], ['start-m-light', 'Day 1'], ['day5-m-light', 'Day 5'], ['back-m-light', 'Back from the course'], ['done-m-light', 'Finished for today'], ['behind-m-light', 'Two days behind'], ['chapters-m-light', 'All chapters done'], ['practice-m-light', 'Before the test'], ['license-m-light', 'Waiting on the license'], ['old-m-light', 'An old link']]],
  '6-phone-more': [5, 300, [['steps-m-light', 'My steps'], ['mine-m-light', 'My info'], ['team-m-light', 'My team'], ['lead-m-light', 'Casey has it open'], ['youin-m-light', 'First minute as an agent'], ['day5-m-dark', 'Dark'], ['steps-m-dark', 'My steps'], ['mine-m-dark', 'My info'], ['team-m-dark', 'My team'], ['license-m-dark', 'Waiting on the license']]],
  '7-leader': [2, 760, [['panel-d-light', 'Marcus’s page on Agents'], ['quiet-d-light', 'Hasn’t checked in for 2 days'], ['lead-d-light', 'Casey opens Marcus’s portal'], ['missing-d-dark', 'What’s left before an agent'], ['ready-d-light', 'Ready'], ['make-d-dark', 'Make Marcus an agent'], ['youin-d-light', 'Marcus’s first minute as an agent'], ['youin-d-dark', 'Dark']]],
}
const b = await chromium.launch()
await Promise.all(Object.entries(S).filter(([k]) => !only || only.split(',').some(o => k.startsWith(o))).map(async ([k, [cols, w, list]]) => {
  const p = await b.newPage({ viewport: { width: cols * (w + 24) + 24, height: 400 } })
  await p.setContent(`<body style="margin:0;padding:24px;background:#7d8590;font:600 16px system-ui;color:#fff;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:24px;align-items:start">${list.map(([f, t]) => `<div><p style="margin:0 0 8px">${t}</p><img style="width:${w}px;border-radius:12px;display:block" src="data:image/png;base64,${readFileSync(`${IN}/${f}.png`).toString('base64')}"></div>`).join('')}</body>`)
  await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${k}.jpg`, type: 'jpeg', quality: 84, fullPage: true }); await p.close()
}))
await b.close()
