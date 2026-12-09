// node sheet.mjs out.png w a.png b.png ... : grid contact sheet, 2 per row, each scaled to width w
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const [out, w, ...files] = process.argv.slice(2)
const imgs = files.map(f => `<figure style="margin:4px;display:inline-block;vertical-align:top"><img src="data:image/png;base64,${readFileSync(f).toString('base64')}" style="width:${w}px;display:block"><figcaption style="font:12px sans-serif">${f.split(/[\/]/).pop()}</figcaption></figure>`).join('')
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: (Number(w) + 10) * 2 + 10, height: 600 } })
await p.setContent(`<body style="margin:0;background:#888">${imgs}</body>`); await p.waitForTimeout(300)
await p.screenshot({ path: out, fullPage: true }); await b.close()
