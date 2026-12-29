// P1282 — Submit a deal around the portal: Athena fills it in and never submits, search and help show it only where it's on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { world } from '../scripts/athenaWorld1235.mjs'
import { deskOf, cardsOf } from '../supabase/functions/athena/core.js'
import { runTool, toolsFor } from '../supabase/functions/athena/tools.js'
import { agentIndex } from './template/findIndex.js'
import { helpFor } from './template/helpFaq.js'
import { PRODUCT_CHOICES } from './template/saleAp1169.js'
import { formOf } from './lib/deals1282.js'
import { wayTo } from './lib/athenaPage1235.js'

const NONE = { first: '', last: '', phone: '', ap: '', carrier: '', product: '', approved: '', draft: '' }
const desk = async () => { const w = world(); const d = await deskOf({ ...w.ctx, text: 'I just sold Ana Ruiz' }); d.f.deals = true; return d }
test('Athena: what she heard is in the form behind the button, and nothing is submitted', async () => {
  const d = await desk(); const r = await runTool(d, 'submit_deal', { ...NONE, first: 'Ana', last: 'Ruiz', ap: '$1,176', carrier: 'Transamerica', approved: 'yes', phone: '+1 (512) 555-0123', product: 'term life', draft: '2027-01-03' })
  assert.ok(r.ok); assert.match(r.next, /isn’t submitted yet/)
  const [link] = cardsOf(d).find(c => c.type === 'go').links; assert.equal(link.label, 'the deal, filled in')
  let got = null; wayTo(link.to, [], { openDeal: f => { got = f } }).act(); const f = formOf(got)
  assert.deepEqual([f.first, f.last, f.ap, f.carrier, f.approved, f.phone, f.product, f.draft], ['Ana', 'Ruiz', '1176', 'Transamerica', true, '5125550123', 'Term life', '2027-01-03'])
})
test('Athena: a Social Security number never gets into it; what they didn’t say stays empty; one button, the newest', async () => {
  const d = await desk(); const no = await runTool(d, 'submit_deal', { ...NONE, first: 'Ana', last: '123-45-6789' }); assert.ok(!no.ok); assert.equal(d.goes.size, 0)
  await runTool(d, 'submit_deal', { ...NONE, first: 'Ana' }); await runTool(d, 'submit_deal', { ...NONE, first: 'Bo' }); assert.equal(d.goes.size, 1)
  let got = null; wayTo([...d.goes][0], [], { openDeal: f => { got = f } }).act(); const f = formOf(got); assert.deepEqual([f.first, f.ap, f.approved, f.draft], ['Bo', '', null, ''])
})
test('Athena: only where it’s on, and then Sold on a lead goes through it', async () => {
  const names = f => toolsFor(f).map(t => t.name); assert.ok(names({ deals: true }).includes('submit_deal')); assert.ok(!names({}).includes('submit_deal'))
  const d = await desk(); assert.match(JSON.stringify(await runTool(d, 'mark_result', { result: 'sold', name: '', said: '' })), /submit_deal/)
  d.f.deals = false; assert.ok(!(await runTool(d, 'submit_deal', { ...NONE, first: 'Ana' })).ok)
})
test('search and help: off = nothing new, Submit a policy only with Servicing', () => {
  const ids = c => agentIndex({ has: () => true, ...c }).map(e => e.id)
  assert.ok(!ids({}).includes('a-deal')); assert.ok(!ids({}).includes('a-submit')); assert.ok(ids({ serve: true }).includes('a-submit')); assert.ok(ids({ deals: 'Discord and WhatsApp' }).includes('a-deal'))
  const help = c => helpFor({ known: true, member: true, ...c }).filter(h => ['deal', 'dealwait'].includes(h.id))
  assert.equal(help({}).length, 0); assert.equal(help({ deals: true }).length, 2); assert.match(JSON.stringify(help({ deals: 'Discord' })[0].a), /post it to Discord/); assert.doesNotMatch(JSON.stringify(help({ deals: true })), /WhatsApp|Discord/)
})
test('her product list is the form’s', async () => { for (const p of PRODUCT_CHOICES) { const d = await desk(); await runTool(d, 'submit_deal', { ...NONE, first: 'A', product: p }); assert.match([...d.goes][0], new RegExp(p)) } })
