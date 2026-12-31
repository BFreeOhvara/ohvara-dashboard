// node scripts/p1296/slop.mjs <base> — the unslop passes, measured: every undrawn page and pop-up of the new look, signs counted by who carries them. AT, THEME, N, ONLY
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const base = process.argv[2], env = process.env, src = readFileSync('src/template/shape/seek.js', 'utf8').replace(/^export /gm, '')
const ways = [...readFileSync('scripts/p1296/pops.mjs', 'utf8').matchAll(/(?:^|[ {,])'?([\w-]+)'?: (?:'([^']+)'|`([^`]+)`)/gm)].map(m => [m[1], (m[2] || m[3]).replace('${C}', '/clients/sample-client-7').replace('${L}', '/leads/sample-lead-1')]).filter(([, w]) => w.startsWith('/'))
const R = s => [`r-${s.replace('/', '-')}`, `/recruit/${s}`], PAGES = [['client', '/clients/sample-client-7'], ['person', '/team?person=s-ben'], ['recruiting', '/team?tab=recruit'], ['board', '/team?tab=board'], ['messages', '/messages'], ['calls', '/calls'], ['carriers', '/carriers'], ['training-list', '/calendar?show=training'], ['billing', '/billing'], ['settings', '/settings'], ['activity', '/activity'], R('day5/today'), R('day5/steps'), R('day5/info'), R('day5/team'), R('ready/today')]
export function signs() {
  const out = {}, add = (k, e, x) => { const own = (e.getAttribute('class') || '').split(' ').slice(0, 2).join('.'), up = e.parentElement.closest('[class]'), c = `${k}: ${x} ${up ? `.${up.getAttribute('class').split(' ').slice(0, 2).join('.')} > ` : ''}${e.tagName.toLowerCase()}${own ? `.${own}` : ''}`; out[c] = (out[c] || 0) + 1 }, live = '.nw-live, .st96-ring, [data-strip], .st96'
  const own = e => [...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())
  for (const e of document.querySelectorAll('body *')) {
    const b = e.getBoundingClientRect(); if (!b.width || !b.height || e.closest(`[data-strip], .st96, .nw-paper, .nw-check, .sr-only, .recharts-wrapper, .lt-bub, [inert]`)) continue
    const s = getComputedStyle(e), w = own(e); if (s.visibility === 'hidden' || Number(s.opacity) === 0) continue
    if (w) {
      if (Number(s.fontWeight) > 600) add('heavy', e, s.fontWeight); if (s.textTransform === 'uppercase') add('capitals', e, e.textContent.trim().slice(0, 16)); if (s.fontStyle === 'italic') add('italic', e, '')
      if (parseFloat(s.letterSpacing) < 0 && parseFloat(s.fontSize) < 18) add('tight', e, `${s.letterSpacing} at ${s.fontSize}`); if (parseFloat(s.letterSpacing) > 1) add('wide', e, s.letterSpacing); if (parseFloat(s.fontSize) < 11 && parseFloat(s.fontSize) > 0) add('tiny', e, s.fontSize)
      if (/\p{Extended_Pictographic}/u.test(e.textContent.replace(/[©®™↻✓]/g, ''))) add('emoji', e, e.textContent.slice(0, 14)); if (/!(\s|$)/.test([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join(''))) add('shouts', e, e.textContent.trim().slice(0, 40))
      if (s.webkitTextFillColor !== s.color) add('gradient text', e, '')
    }
    if (/gradient/.test(s.backgroundImage) && !e.closest('.nw-paper, .nw-check, [data-real]')) add('gradient', e, s.backgroundImage.slice(0, 60))
    if (s.backdropFilter !== 'none') add('glass', e, s.backdropFilter); if (s.animationName !== 'none' && s.animationIterationCount === 'infinite') add('loops', e, s.animationName)
    if (/(^|, )all\b/.test(s.transitionProperty) && s.transitionDuration !== '0s') add('transition all', e, s.transitionDuration)
    const sh = s.boxShadow.match(/rgba?\((\d+), (\d+), (\d+)/g) || []; for (const c of sh) { const [r, g, l] = c.match(/\d+/g).map(Number); if (Math.max(r, g, l) - Math.min(r, g, l) > 40 && !/0px 0px 0px|inset/.test(s.boxShadow)) { add('colored shadow', e, s.boxShadow.slice(0, 50)); break } }
    const pads = ['paddingTop', 'paddingLeft', 'paddingBottom', 'paddingRight', 'rowGap', 'columnGap', 'marginTop', 'marginBottom'].filter(k => { const v = parseFloat(s[k]); return v > 4 && v < 60 && v % 2 }); if (pads.length && !e.closest('svg')) add('off grid', e, pads.map(k => `${k} ${s[k]}`).join(', '))
    const r = parseFloat(s.borderTopLeftRadius); if (r >= b.height / 2 && b.height > 26 && b.width > b.height * 1.6 && (s.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(s.borderTopWidth))) add('pill', e, `${Math.round(b.width)}x${Math.round(b.height)}`)
    if (e.tagName === 'svg' && e.classList.contains('lucide')) { const k = Number(e.getAttribute('stroke-width')); if (k && Math.abs(k - 2) > .6) add('stroke', e, k) }
  }
  return out
}
if (process.argv[1].endsWith('slop.mjs')) {
  const b = await chromium.launch(), at = env.AT || 'desk', theme = env.THEME || 'dark', phone = at === 'phone', all = {}, jobs = [...PAGES, ...ways].filter((_, i) => !env.PART || i % 2 === Number(env.PART) - 1).filter(([k]) => !env.ONLY || env.ONLY.split(',').includes(k)); let n = 0
  await Promise.all(Array.from({ length: Number(env.N || 5) }, async () => {
    const x = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone }); await x.addInitScript(([t, s]) => { localStorage.setItem('ohvara-theme', t); window.__seek = s }, [theme, src]); const p = await x.newPage()
    for (let j; (j = jobs.shift());) { const [k, way] = j, [path, ...rest] = way.split(' | '), [a, q = ''] = path.split('?'), none = way.includes('products=none')
      try { await p.goto(`${base}/template${a === '/' ? '' : a}?look=new${none || a.startsWith('/recruit/') ? '' : '&agency=house'}${q ? `&${q}` : ''}`); await p.waitForSelector('.nw-page, .nw-rec, main', { timeout: 15000 }); await p.waitForTimeout(700)
        if (rest.length) await p.evaluate(async ([w, ph]) => { const seek = new Function(`${window.__seek}; return seek`)(), r = await seek(w, ph); if (r.el) r.el.click() }, [way.replace(/ \| (@\w+)$/, ' | $1 | any .'), phone]); await p.waitForTimeout(700)
        const s = await p.evaluate(signs); n++; for (const [c, m] of Object.entries(s)) { const o = (all[c] ||= { n: 0, on: new Set() }); o.n += m; o.on.add(k) } } catch (e) { console.log(k, e.message.split('\n')[0].slice(0, 100)) } }
  }))
  await b.close(); console.log(`${n} opened, ${at} ${theme}`); for (const [c, o] of Object.entries(all).sort((x, y) => x[0].split(':')[0].localeCompare(y[0].split(':')[0]) || y[1].n - x[1].n)) console.log(`${c} ×${o.n} (${[...o.on].slice(0, 3).join(' ')})`)
}
