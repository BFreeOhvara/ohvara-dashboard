// Try the deal reader on real posts without touching WhatsApp, Discord or Ohvara.
//   npm run try -- samples.txt          (posts separated by a line with just ---)
//   echo "$1416 Moo / IMM / Inbound" | npm run try
// Uses the AI when ANTHROPIC_API_KEY is set, else the rules. Prints what the bot would do with each post.
import { readFileSync } from 'node:fs'
import { winLine, money } from './parse.js'
import { readPost } from './ai.js'

const file = process.argv[2]
const raw = file ? readFileSync(file, 'utf8') : readFileSync(0, 'utf8')
const posts = raw.split(/^\s*---\s*$/m).map(s => s.trim()).filter(Boolean)
const at = process.env.POSTED_AT ? Date.parse(process.env.POSTED_AT) : Date.now()
for (const [i, p] of posts.entries()) {
  const r = await readPost(p, { postedAt: at, bare: process.env.BARE_AMOUNT || 'ap' })
  console.log(`\n#${i + 1} ${p.replace(/\s+/g, ' ').slice(0, 90)}   [${r.by}]`)
  if (r.status === 'not_approved') console.log('   → not approved yet: ignored (not saved, not posted)')
  else if (!r.deals.length) console.log('   → not a deal: ignored')
  for (const d of r.deals) {
    if (d.draft) console.log(`   → COUNT  AP ${money(d.ap)} · ${d.carrier || 'no carrier'} · draft ${d.draft}   #wins: ${winLine({ name: 'Agent', ...d })}`)
    else console.log(`   → ASK LEADERS  AP ${money(d.ap)} · ${d.carrier || 'no carrier'} · no draft date or IMM`)
  }
}
