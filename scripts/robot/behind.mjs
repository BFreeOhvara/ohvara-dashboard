// P1248: buttons with nothing behind them. The sample portal can do everything; the real one has its own list of saves. A page that calls one only the
// sample has says "done" and keeps nothing, and nobody finds out: marking a client Lapsed was one. The code itself tells, so this
// needs no copy. A page that first looks whether the save exists (!save) is fine.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SIDES = { full: ['useSampleActions', 'agentRealData.js', 'useActionsReal'], va: ['useFulActions', 'fulRealData.js', 'useFulActionsReal'], admin: ['useAdmActions', 'admRealData.js', ''] }
const code = (dir, ok) => readdirSync(dir, { recursive: true }).map(f => f.replace(/\\/g, '/')).filter(f => /\.jsx?$/.test(f) && !/\.test\./.test(f) && ok(f)).map(f => [f, readFileSync(join(dir, f), 'utf8')])

export function behind(src = fileURLToPath(new URL('../../src', import.meta.url))) {
  const hooks = code(join(src, 'hooks'), f => /real/i.test(f)), pages = code(src, f => !/^hooks\/|(^|\/)data(\.js|\/)/.test(f)), out = []
  for (const [who, [hook, file, part]] of Object.entries(SIDES)) {
    // the real saves: the list in that role's own file, or any other "real" file when the list takes some from there (...)
    const own = hooks.find(([f]) => f.endsWith(file))?.[1] ?? '', from = part ? own.indexOf(`function ${part}`) : 0, list = own.slice(Math.max(from, 0), part ? own.indexOf('\n}\n', from) : undefined)
    if (from < 0 || !list) throw new Error(`Where did the real saves in src/hooks/${file} go? Tell scripts/robot/behind.mjs`)
    const real = /^\s+\.\.\.\w/m.test(list) ? hooks.map(h => h[1]).join('\n') : list, asks = new Map()
    for (const [f, s] of pages) {
      const names = [...s.matchAll(new RegExp(`\\{([^{}]+)\\} = ${hook}\\(\\)`, 'g'))].flatMap(m => m[1].split(',').map(n => n.split(/[:=]/)[0].trim()))
      for (const [, as] of s.matchAll(new RegExp(`(\\w+) = ${hook}\\(\\)`, 'g'))) for (const [, n] of s.matchAll(new RegExp(`(?<![\\w.])${as}\\??\\.(\\w+)`, 'g'))) names.push(n)
      for (const n of new Set(names)) if (/^\w+$/.test(n) && !new RegExp(`(?<![\\w.])${n}\\s*[:(,}]`).test(real) && !new RegExp(`!(\\w+\\.)?${n}\\b`).test(s)) asks.set(n, [...(asks.get(n) || []), f])
    }
    for (const [n, where] of asks) out.push({ key: `nothing behind ${who} ${n}`, kind: 'behind', who, size: '', theme: '', page: '', did: `uses the button for "${n}" (${where.join(', ')})`, saw: 'the page can say it\'s done, but nothing is saved: only the sample portal has that save' })
  }
  return out
}
