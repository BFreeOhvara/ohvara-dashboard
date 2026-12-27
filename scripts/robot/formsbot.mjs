// P1239: plays the forms bot for the robot. It asks the copy's own door for work with a key made for this run, opens the practice page in a
// window of its own, fills in what it was given by the names on the page, sends the picture, reads the page back, and presses the button only
// when told to send. Everything but the practice page is refused, so it can't reach a real form.
import { readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { extname } from 'node:path'
import { keys, q } from '../copy/db.mjs'
const PAGE = /^https:\/\/portal\.ohvara\.com\/practice-forms\/([a-z-]+\.(?:html|css|js))$/, TYPE = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' }

// One job on its practice page. Gives back what the bot says when it's done. file(link) and picture(link, bytes) do the asking.
export async function fillPage(browser, job, { file, picture }) {
  if (!PAGE.test(job.open)) throw new Error('the forms door gave a real page to a test team')
  const c = await browser.newContext({ viewport: { width: 1000, height: 900 }, serviceWorkers: 'block' })
  try {
    await c.route('**/*', r => { const m = PAGE.exec(r.request().url()); return m ? r.fulfill({ contentType: TYPE[extname(m[1])], body: readFileSync(`public/practice-forms/${m[1]}`) }) : r.abort() })
    const p = await c.newPage(); p.setDefaultTimeout(8000); await p.goto(job.open)
    if (job.tab) await p.getByRole('tab', { name: job.tab, exact: true }).click()
    const form = p.locator('form:visible'), read = []
    for (const f of job.fields) {
      if (f.how === 'tick') { const box = form.getByRole('group', { name: f.field, exact: true }); for (const s of f.put) await box.getByLabel(s, { exact: true }).check(); read.push({ field: f.field, value: await box.locator('input:checked').evaluateAll(l => l.map(e => e.labels[0].textContent.trim())) }); continue }
      const el = form.getByLabel(f.field, { exact: true })
      if (f.how === 'pick') await el.selectOption({ label: f.put })
      else if (f.how === 'date') { const [m, d, y] = f.put.split('/'); await el.fill(`${y}-${m}-${d}`) }
      else if (f.how === 'file') await el.setInputFiles({ name: 'document.pdf', mimeType: 'application/pdf', buffer: await file(f.file) })
      else await el.fill(f.put)
      read.push({ field: f.field, value: f.how === 'file' ? 'document.pdf' : f.how === 'pick' ? await el.evaluate(e => e.selectedOptions[0].textContent) : await el.inputValue() })
    }
    if (job.do === 'fill') { await picture(job.picture, await p.screenshot({ fullPage: true })); return { did: 'filled', read } }
    await form.getByRole('button', { name: job.button, exact: true }).click(); await p.locator('h1').filter({ hasText: job.page_says }).waitFor()
    await picture(job.picture, await p.screenshot({ fullPage: true })); return { did: 'sent', said: await p.locator('h1').innerText() }
  } finally { await c.close() }
}
const picture = async (link, body) => { const r = await fetch(link, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body }); if (r.status !== 200) throw new Error(`the picture link answered ${r.status}`) }
const getFile = async link => {
  const r = await fetch(link); if (r.status !== 200) throw new Error(`the file link answered ${r.status}`)
  const b = Buffer.from(await r.arrayBuffer()); if ((await fetch(link)).status !== 410) throw new Error('a file link worked twice'); return b
}

export async function formsBot(ctx, browser) {
  const { url } = await keys(), key = `fdoor_${randomBytes(32).toString('hex')}`   // made here, kept nowhere: only its scramble is saved, on the copy
  await ctx.sql(`insert into form_teams (team_id, is_on, key_hash, key_ends, key_at) values (${q(ctx.team)}, true, ${q(createHash('sha256').update(key).digest('hex'))}, ${q(key.slice(-4))}, now())
    on conflict (team_id) do update set is_on = true, key_hash = excluded.key_hash, key_ends = excluded.key_ends, key_at = now()`)
  const ask = async b => { const r = await fetch(`${url}/functions/v1/forms-door`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(b) }), j = await r.json(); if (r.status !== 200) throw new Error(`the forms door answered ${r.status}: ${j.error}`); return j }
  const one = async job => { const r = await fillPage(browser, job, { file: getFile, picture }); return ask({ type: 'done', job: job.job, ...r }) }
  // Everything that's waiting, one at a time, like the real one. Gives back what it did: ['fill upline', ...]
  return { async round() { const did = []; for (let i = 0; i < 12; i++) { const job = await ask({ type: 'next' }); if (!job.job) { if (job.again) continue; return did } const r = await one(job); if (r.did_not_match) throw new Error(`the page didn't take: ${r.did_not_match.join(', ')}`); did.push(`${job.do} ${job.form}`) } throw new Error('the forms door never ran out of work') } }
}
