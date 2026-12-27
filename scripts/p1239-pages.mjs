// P1239 — a stand-in bot does all three forms on their practice pages in a real browser, from the very job the door hands out: fill, read back,
// press once, and what the page says counts as sent.   node scripts/p1239-pages.mjs [folder for pictures]
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { BOT, factKey, fillIn, jobFor, settle } from '../src/lib/forms1239.js'
import { fillPage } from './robot/formsbot.mjs'
const OUT = process.argv[2] || 'qa/p1239', today = '2026-12-27'; mkdirSync(OUT, { recursive: true })
const p = { id: 'p', name: 'Ria Stone', npn: '20010099', agreed_at: '2026-12-20', states: ['TX', 'AZ', 'CO', 'FL', 'GA', 'MD', 'MI', 'NC', 'OH', 'PA', 'VT'], carriers: [{ name: 'Americo', status: 'Completed' }], dates: {}, info: { first: 'Ria', last: 'Stone', email: 'ria@example.invalid', phone: '5125550144', state: 'Texas' }, done: { academy_exam: { by: 'Nate Lead' }, crm: { by: 'Nate Lead' } }, files: [{ id: 'a', kind: 'Academy certificate' }, { id: 'b', kind: 'NIPR receipt' }], forms: { oks: {}, facts: {}, jobs: {}, up: { name: 'Nate Lead', email: 'nate@example.invalid' } } }
const b = await chromium.launch(); let n = 0, bad = 0; const ok = (w, x, m) => { n++; if (!x) { bad++; console.log('BAD ', w, JSON.stringify(m)) } }
for (const form of BOT) {
  if (form !== 'upline') p.done.upline = { by: 'Nate Lead' }   // the leader’s form goes first
  for (const a of fillIn(form, p, {}).asks) p.forms.facts[factKey(form, a.k)] = { v: a.options.includes('No outside carriers') ? 'No outside carriers' : 'Yes', saw: a.saw }
  const x = fillIn(form, p, {}); ok(`${form}: every answer is there`, !x.asks.length && !x.missing.length, [x.asks, x.missing])
  const job = { id: 'j', form, practice: true, tries: 1, pic: 'x', answers: x.answers }, links = Object.fromEntries(x.answers.filter(a => a.how === 'file').map(a => [a.k, 'link']))
  const io = k => ({ file: async () => Buffer.from('%PDF-1.4'), picture: async (_, bytes) => writeFileSync(`${OUT}/page-${form}-${k}.png`, bytes) })
  const f = await fillPage(b, jobFor({ ...job, status: 'filling' }, { base: 'https://portal.ohvara.com', today, links, pic: 'pic' }), io('filled')), s1 = settle({ ...job, status: 'filling' }, f, { today })
  ok(`${form}: filled, read back, stops for a leader`, s1.to === 'check' && !s1.off, [s1, f.read])
  const s = await fillPage(b, jobFor({ ...job, status: 'sending' }, { base: 'https://portal.ohvara.com', today, links, pic: 'pic' }), io('sent')), s2 = settle({ ...job, status: 'sending' }, s, { today })
  ok(`${form}: pressed once, and the page says it went`, s2.to === 'sent', [s2, s])
}
await b.close(); console.log(`${n - bad} of ${n} checks passed`); process.exit(bad ? 1 : 0)
