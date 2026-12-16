// P1188 — try the parser on real posts without touching WhatsApp, Discord or Ohvara.
//   npm run try -- samples.txt          (posts separated by a line with just ---)
//   echo "SOLD $1,440 AP MOO FE" | npm run try
// Prints each post's deals and the #wins line Discord would get. BARE_AMOUNT=monthly|skip changes bare "$120".
import { readFileSync } from 'node:fs'
import { parseDeals, winLine } from './parse.js'

const file = process.argv[2]
const raw = file ? readFileSync(file, 'utf8') : readFileSync(0, 'utf8')
const posts = raw.split(/^\s*---\s*$/m).map(s => s.trim()).filter(Boolean)
for (const [i, p] of posts.entries()) {
  const deals = parseDeals(p, { bare: process.env.BARE_AMOUNT || 'ap' })
  console.log(`\n#${i + 1} ${p.replace(/\s+/g, ' ').slice(0, 90)}`)
  if (!deals.length) console.log('   → not a deal')
  for (const d of deals) console.log('   → ' + winLine({ name: 'Agent', ...d }))
}
