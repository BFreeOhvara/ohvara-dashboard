// P1188 — Saint Imperial deal bot: WhatsApp deal posts → Ohvara team wins → Discord #wins; Discord /role.
// P1199: leaderboard posts daily / weekly / monthly at 9 PM CT, "Who is this?" alerts for unnamed numbers, the logo.
// Health: GET /health (JSON; 503 until WhatsApp is open), GET /alive (200 while the process runs). QR to log WhatsApp in: GET /qr?key=<QR_KEY> (only while it's waiting for a scan).
import { createServer } from 'node:http'
import QRCode from 'qrcode'
import { startWhatsApp, wa, checkQuiet } from './whatsapp.js'
import { checkHistory } from './history.js'
import { startDiscordBot } from './discordBot.js'
import { health, sweep, retireOldBoard } from './deals.js'
import { loadAliases } from './carriers.js'
import { nameHealth } from './names.js'
import { heardHealth } from './hearing.js'
import { postDeals, ownGroupTest } from './dealPosts.js'

const PORT = Number(process.env.PORT || 8080)
const QR_KEY = (process.env.QR_KEY || '').trim()
const started = new Date().toISOString()

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  // Railway's deploy check: the process is up (WhatsApp may still be waiting for the QR scan)
  if (url.pathname === '/alive') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok') }
  if (url.pathname === '/health') {
    const ok = health.whatsapp === 'open' && Date.now() - Date.parse(health.last_sweep_at || 0) < 10 * 60 * 1000
    res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    return res.end(JSON.stringify({ ok, started, group: wa.groupName, ...health, hearing: heardHealth(), name_chats: nameHealth }))
  }
  if (url.pathname === '/qr') {
    if (!QR_KEY || url.searchParams.get('key') !== QR_KEY) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
    if (!wa.qr) return res.end(`<meta http-equiv="refresh" content="5"><body style="font:16px system-ui;padding:32px">WhatsApp is ${health.whatsapp}. Nothing to scan.</body>`)
    const img = await QRCode.toDataURL(wa.qr, { margin: 2, width: 360 })
    return res.end(`<meta http-equiv="refresh" content="20"><body style="font:16px system-ui;padding:32px;text-align:center">
      <h2>Scan with the bot's phone</h2><p>WhatsApp → Settings → Linked devices → Link a device</p><img src="${img}" alt="QR"><p>The code changes every 20 seconds; this page refreshes itself.</p></body>`)
  }
  res.writeHead(404); res.end()
}).listen(PORT, () => console.log(`health on :${PORT}`))

await loadAliases().catch(e => console.error('carrier words', e.message))   // P1222: before the first post is read
await startWhatsApp()
await startDiscordBot().catch(e => console.error('discord bot', e.message))
await retireOldBoard().catch(e => console.error('retire old board', e.message))   // P1199: once
await sweep()
setInterval(sweep, 60 * 1000)
setInterval(() => postDeals(wa), 15 * 1000)          // P1282: deals submitted in Ohvara, into the group
setInterval(() => ownGroupTest(wa), 60 * 1000)        // P1282: once, when the bot state asks for it
setInterval(checkQuiet, 10 * 60 * 1000)              // P1282: connected but hearing nobody
setInterval(() => checkHistory(wa), 60 * 1000)      // P1227: once, when the bot state asks for it

process.on('unhandledRejection', e => console.error('unhandled', e?.message || e))
