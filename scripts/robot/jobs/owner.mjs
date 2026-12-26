// P1279: a test that needs Brayden. The robot taps I'm ready as the test admin, then plays the phone company: it sends the copy the same signed
// messages Twilio would, so everything but the ringing is the real thing. The copy can't ring anybody (scripts/copy/caught.ts).
import { createHmac } from 'node:crypto'
import { COMPUTER, PHONE, kept, must, no, phone, read, shows, step, use, words, worker } from './kit.mjs'
import { addLead } from '../lib.mjs'
import { keys } from '../../copy/db.mjs'

const TOKEN = 'not-a-real-key'   // the copy's made-up one (scripts/copy/caught.ts); on live this signs nothing
async function twilio(event, id, form = {}) {
  const url = `${(await keys()).url}/functions/v1/help-voice?event=${event}&dc=${id}`, f = { AccountSid: `AC${'0'.repeat(32)}`, CallSid: `CA${'0'.repeat(32)}`, ...form }
  const sign = createHmac('sha1', TOKEN).update(url + Object.keys(f).sort().map(k => k + f[k]).join('')).digest('base64')
  const r = await fetch(url, { method: 'POST', headers: { 'X-Twilio-Signature': sign, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f) })
  if (!r.ok) no(`the phone company's "${event}" message answered ${r.status}`)
  return r.text()
}

const owntest = { area: 'admin', does: 'a test that needs Brayden: one tap, the call goes through, and it says It works', async run(ctx, wide) {
  const agent = await worker(ctx), admin = await ctx.fresh('admin'), cell = phone(), db = ctx.db, mine = { admin_id: admin.id, test_key: 'real_call' }
  const lead = await addLead(ctx.run, agent, { name: 'Tester', outcome: 'follow_up', call_consent_at: new Date().toISOString() })
  const num = await read(db.from('deedstone_numbers').insert({ phone: phone(), label: `robot ${ctx.run.id}`, pool: 'main', active: true, status: 'active' }).select('id').single(), 'number')
  const runs = () => read(db.from('owner_test_runs').select('id, call_id, result, why, heard').match(mine), 'runs')
  const wipe = async () => { await read(db.from('owner_test_runs').delete().match(mine), 'old runs'); await read(db.from('owner_test_setup').delete().match(mine), 'old setup') }
  try {
    await wipe()
    await read(db.from('deedstone_agent_lines').upsert({ agent_id: agent.id, number_id: num.id, home_number_id: num.id, call_phone: cell, call_phone_at: new Date().toISOString() }), 'line')
    await read(db.from('owner_test_setup').insert({ ...mine, cell, agent_id: agent.id, lead_id: lead }), 'setup')
    await use(ctx, 'owntest', admin, { wide, allow: [{ fn: ['fulfillment-call:test_call'], rpc: ['owner_test_heard'] }], path: '/admin/tests' }, async page => {
      const card = '[data-test-card="real_call"]', ready = page.locator(card).getByRole('button', { name: 'I’m ready' })
      await step(page, 'tapped I\'m ready twice, fast', async () => {
        await shows(page, `${card} .t79-go`, 'the page, but no I\'m ready button'); await ready.dblclick()
        await shows(page, `${card}[data-state="going"], ${card} .t79-stop`, 'nothing, after the tap')
        const stop = page.locator(`${card} .t79-stop`); if (await stop.isVisible()) no(`"${await stop.innerText()}"`)
      })
      const { call_id: id } = (await kept('the test call', runs, r => r.length > 0, page))[0]
      const calls = await read(db.from('deedstone_calls').select('id, agent_phone, from_number, client_phone').eq('lead_id', lead), 'calls')
      must((await runs()).length === 1 && calls.length === 1 && calls[0].agent_phone === cell, `${calls.length} calls from one test`)
      await step(page, 'picked up and pressed 1', async () => {
        await twilio('ds_bridge', id); await words(page, /Press 1 on your phone/, 'the page never said to press 1')
        const said = await twilio('ds_bridge_go', id, { Digits: '1' }); must(/<Conference/.test(said), `after pressing 1, the phone says "${said.replace(/<[^>]+>/g, ' ').trim()}"`)
      })
      await step(page, 'the robot picked up', async () => { await twilio('ds_client', id); await words(page, /You’re connected/, 'the page never said they were connected') })
      await step(page, 'hung up', async () => {
        await twilio('ds_agent_leg', id, { CallStatus: 'completed' }); await twilio('ds_client_leg', id, { CallStatus: 'completed' })
        await words(page, /It works[\s\S]*Could you hear the robot/, 'the page never said It works')
      })
      await step(page, 'said they heard it', async () => {
        await page.locator(card).getByRole('button', { name: 'Yes, I heard it' }).click(); await words(page, /And you heard the robot/, 'the answer never showed')
        await kept('the answer', runs, r => r.length === 1 && r[0].result === 'works' && r[0].heard === true, page)
      })
    })
    for (const kind of [agent, null]) await use(ctx, 'owntest', kind, { wide: wide === PHONE ? PHONE : COMPUTER, path: '/admin/tests' }, async page =>
      step(page, 'opened it without being an admin', async () => { await page.waitForTimeout(1500); must(!/Tests that need you/.test(await page.evaluate(() => document.body.innerText)), 'the admin\'s test page') }))
  } finally { await wipe(); await db.from('deedstone_numbers').delete().eq('id', num.id) }
} }

export const jobs = { owntest }
