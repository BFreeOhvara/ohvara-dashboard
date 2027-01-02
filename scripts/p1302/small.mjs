// P1302 — nothing under 14 px in the new look, also in what's reused from the real portal: every size under 14 in today's own styles, said again at 14 for
// the new look only. Writes src/template/shape/small.css.   node scripts/p1302/small.mjs   (again after a shared style gets a new small size; src/p1302.test.js says when)
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import postcss from 'postcss'
const SKIP = /badge|xs-|print|banner|ov-(sel|gs)-meta/, px = v => { const m = /^([\d.]+)(px|rem)$/.exec(v.trim()); return m ? m[1] * (m[2] === 'rem' ? 16 : 1) : null }
export const files = () => globSync('src/**/*.css').map(f => f.replace(/\\/g, '/')).filter(f => !f.includes('/shape/') && (f.startsWith('src/template/') || f === 'src/index.css')).sort()
export function small() {
  const out = []
  for (const f of files()) {
    const by = new Map()
    postcss.parse(readFileSync(f, 'utf8')).walkDecls(/^font(-size)?$/, d => {
      const size = d.prop === 'font-size' ? px(d.value) : px((d.value.match(/[\d.]+(px|rem)/) || [''])[0]), r = d.parent
      if (size == null || size <= 0 || size >= 14 || r.type !== 'rule' || r.parent.type === 'atrule' && !/^(media|supports|container)$/.test(r.parent.name)) return
      const at = r.parent.type === 'atrule' ? `@${r.parent.name} ${r.parent.params}` : '', sel = r.selectors.filter(s => !SKIP.test(s) && !/^(:root|html|body)\b/.test(s)).map(s => `html:where([data-look='new']) ${s}`)
      if (sel.length) by.set(at, [...(by.get(at) || []), ...sel])
    })
    for (const [at, sel] of by) { const rule = `${[...new Set(sel)].join(',\n')} { font-size: 14px; }`; out.push(`/* ${f} */\n${at ? `${at} {\n${rule}\n}` : rule}`) }
  }
  return `/* P1302 — made by scripts/p1302/small.mjs, don't change it here: the small words of today's own parts at 14, in the new look only. */\n${out.join('\n')}\n`
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) { const s = small(); writeFileSync('src/template/shape/small.css', s); console.log(s.length, 'bytes', files().length, 'files') }
