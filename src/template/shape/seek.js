// P1296 — finds one thing on the sample and says where it is on the screen: What's where opens a page with ?find=<the line>, and this goes there
// the way a person would (the menu, a tab, a button) and hands back the thing itself. A way is one string: 'address | click | click | the thing'.
// A thing is 'what words': link, button, tab, field, h (a title), row or any, and the words are a pattern. Words with nothing before them are 'any'.
// @add, @me, @menu, @help, @bell, @search, @athena are the ways into those from any page: a phone has them behind Menu.
const doc = globalThis.document
const WAYS = {
  add: [['button ^Add$'], ['button ^Menu$', 'button ^Add$']], me: [['button ^Your menu'], ['button ^Menu$']], menu: [[], ['button ^Menu$']],
  help: [['button ^Help$'], ['button ^Menu$', 'button ^Help$']], bell: [['button ^Notifications'], ['button ^Notifications']],
  search: [['button ^Search'], ['button ^Menu$', 'button ^Search']], athena: [['button Ask Athena'], ['button ^Menu$', 'button Ask Athena']],
}
export const partsOf = (way, phone) => {
  const [at, ...rest] = (Array.isArray(way) ? way[phone ? 1 : 0] : way).split(' | ')
  return { at, steps: rest.slice(0, -1).flatMap(s => (s[0] === '@' ? WAYS[s.slice(1)][phone ? 1 : 0] : [s])), thing: rest.at(-1) }
}

const KINDS = {
  link: 'a[href]', button: 'button, [role="button"], [role="menuitem"], [role="switch"], [role="combobox"], summary, a[href], label', tab: '[role="tab"], button, a[href]', field: 'input, select, textarea, [role="combobox"], [role="switch"]',
  h: 'h1, h2, h3, h4, dt, legend, .nw-card-h, [data-h]', row: 'a[href], tr, li, article, button', any: '*',
}
const POPS = '.fx-layer:not(.is-leaving), .tp-layer:not(.is-leaving), .cs, .a35, [role="dialog"], .ma-sheet:not(.is-leaving), .ma-layer:not(.is-leaving), .ma-layer-r'
const tidy = s => (s || '').replace(/\s+/g, ' ').trim()
const seen = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ visibilityProperty: true, opacityProperty: false }) && !e.closest('.sr-only, [inert], [data-strip], .st96') }
const names = e => [e.getAttribute('aria-label'), tidy(e.innerText) || e.querySelector('[aria-label]')?.getAttribute('aria-label'), e.placeholder, e.title, e.matches('input, select, textarea') ? tidy(e.closest('label')?.innerText || (e.id && doc.querySelector(`label[for="${e.id}"]`)?.innerText)) : null].filter(Boolean)
export function look(s) {
  const [, kind = 'any', words] = /^(?:(link|button|tab|field|h|row|any) )?(.*)$/.exec(s), re = new RegExp(words, 'i')
  const pops = [...doc.querySelectorAll(POPS)].filter(seen), in_ = root => {
    const all = [...root.querySelectorAll(KINDS[kind])].filter(e => seen(e) && names(e).some(n => re.test(n)))
    // The smallest thing that says it: a card says everything its button says too.
    return all.find(e => !all.some(x => x !== e && e.contains(x))) || null
  }
  for (const p of pops.reverse()) { const e = in_(p); if (e) return e }
  return in_(doc.body)
}
const wait = ms => new Promise(r => { setTimeout(r, ms) })
async function until(s, ms) { for (let t = 0; t < ms; t += 100) { const e = look(s); if (e) return e; await wait(100) } return null }
// Goes the way and hands back { el } or { lost: what it couldn't find }.
export async function seek(way, phone) {
  const { steps, thing } = partsOf(way, phone)
  for (const s of steps) { const e = await until(s, 7000); if (!e) return { lost: s }; e.scrollIntoView({ block: 'center' }); e.click(); await wait(450) }
  const el = await until(thing, 7000)
  if (!el) return { lost: thing }
  el.scrollIntoView({ block: 'center', inline: 'nearest' }); await wait(250)
  const now = el.isConnected ? el : await until(thing, 3000)   // the page can draw it again while it scrolls
  return now ? { el: now } : { lost: thing }
}
