import process from 'node:process'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'
const ROOT = resolve(process.argv[2]); const URL_ = process.argv[3]; const W = +process.argv[4] || 1920, H = +process.argv[5] || 1080; const EXPR = process.argv[6]
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'; process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), server: { port: 5300 + Math.floor(Math.random() * 400), fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen(); const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: W, height: H }, hasTouch: W < 700 })
const errors = []; page.on('pageerror', e => errors.push(e.message))
await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
await page.goto(base + URL_, { waitUntil: 'networkidle' }); await page.waitForTimeout(1400)
console.log(JSON.stringify(await page.evaluate(EXPR), null, 1)); if (errors.length) console.log('ERR', errors)
if (process.argv[7]) await page.screenshot({ path: process.argv[7], fullPage: true })
await browser.close(); await server.close()
