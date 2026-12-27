// P1239 — made-up forms for the sample portal. ?forms=1 turns them on (asked once, when the page loads). In memory only; nothing is sent.
import { ASKED, factKey, fillIn, formOf } from '../lib/forms1239.js'
export const formsOn = new URLSearchParams(globalThis.location?.search || '').get('forms') === '1'
const at = n => new Date(Date.now() - n * 86400000).toISOString(), wait = () => new Promise(r => setTimeout(r, 250))
const by = 'Marcus Taylor', tick = n => ({ at: at(n), by }), file = (kind, n) => ({ id: `ff-${kind}`, kind, at: at(n) })
const oks = (...keys) => Object.fromEntries(keys.map(k => [k, { v: formOf(k).v, at: at(2), off: null }]))
const up = { name: 'Dana Whitfield', email: 'dana@example.com' }
const known = (first, last, npn) => ({ agreed_at: at(20), info: { first, last, email: `${first.toLowerCase()}.vtr@example.com`, phone: '(512) 555-0166', state: 'Texas', npn }, files: [file('Academy certificate', 1), file('NIPR receipt', 2)] })
const yes = (p, form) => { const x = fillIn(form, p, {}); return { ...p, forms: { ...p.forms, facts: { ...p.forms.facts, ...Object.fromEntries(x.asks.map(a => [factKey(form, a.k), { v: a.options.includes('No outside carriers') ? 'No outside carriers' : 'Yes', saw: a.saw, at: at(0), by }])) } } } }
const job = (p, form, status, more = {}) => { const q = yes(p, form); let r = yes(q, form); r = yes(r, form); return { ...r, forms: { ...r.forms, jobs: { ...r.forms.jobs, [form]: { id: `j-${p.id}-${form}`, status, hash: 'h1', pic: true, practice: true, answers: fillIn(form, r, {}).answers, how: null, ...more } } } } }
// Four people, each at a different place.
export function sampleForms(p) {
  if (!formsOn) return p
  const f = { oks: oks(...ASKED), facts: {}, jobs: {}, up }, done = (...k) => ({ ...p.done, ...Object.fromEntries(k.map(x => [x, tick(3)])) })
  if (p.id === 't13') return { ...p, ...known('Grace', 'Kim', p.npn), done: { ...done('eterna', 'vtr', 'academy_exam') }, forms: f }                       // her leader's questions
  if (p.id === 't14') return job({ ...p, ...known('Victor', 'Andrade', p.npn), dates: {}, done: done('eterna', 'vtr', 'academy_exam', 'upline'), forms: { ...f, jobs: { upline: { id: 'j-u', status: 'sent', how: 'bot', by: 'Dana Whitfield', sent_at: at(1), answers: [], practice: true } } } }, 'orientation', 'check')
  if (p.id === 't7') return job({ ...p, ...known('Imani', 'Brooks', p.npn), done: done('eterna'), forms: f }, 'state_proof', 'hand', { why: 'unsure', unsure: true })
  if (p.id === 't2') return { ...p, ...known('Malik', 'Osborne', p.npn), files: [], done: done('eterna'), past_carriers: true, forms: { ...f, oks: { ...oks('eterna', 'upline'), state_proof: { v: 1, at: at(1), off: at(1) } } } }
  return p
}
export const sampleMine = me => (formsOn ? { ...me, forms: me.forms || { on: true, practice: true, oks: {}, sent: {}, going: [] } } : me)
export const sayForms = (me, c) => ({ ...me, forms: { ...me.forms, oks: { ...me.forms?.oks, ...Object.fromEntries(Object.entries(c.forms).map(([k, v]) => [k, v ? { v, at: at(0), off: null } : { v: 1, at: at(0), off: at(0) }])) } } })
// A drawing, not a picture of anybody's form
const PIC = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="${'http:'}//www.w3.org/2000/svg" width="640" height="420" font-family="sans-serif"><rect width="640" height="420" fill="white" /><text x="28" y="48" font-size="22" font-weight="700" fill="black">Sample picture of the filled-in form</text>${['First name', 'Last name', 'Email', 'NPN', 'Program'].map((t, i) => `<text x="28" y="${92 + i * 62}" font-size="14" fill="dimgray">${t}</text><rect x="28" y="${102 + i * 62}" width="584" height="34" rx="6" fill="none" stroke="silver" />`).join('')}${'<'}/svg>`)}`
export const sampleFormsApi = (get, putP) => ({
  async do(id, form, what, x) {
    await wait()
    const p = get(id), f = p.forms, j = f.jobs[form], set = m => putP(id, { ...p, ...m }), setJob = m => set({ forms: { ...f, jobs: { ...f.jobs, [form]: m && { ...j, ...m } } } })
    if (what === 'facts') { const facts = { ...f.facts }; for (const [k, v] of Object.entries(x)) if (v) facts[k] = { ...v, at: at(0), by: up.name }; else delete facts[k]; return set({ forms: { ...f, facts } }) }
    if (what === 'send') return setJob({ status: 'send', by: up.name })
    if (what === 'mine') return setJob({ status: 'hand', why: 'mine' })
    if (what === 'again') return setJob(null)
    return set({ done: { ...p.done, [form]: { at: at(0), by: up.name } }, forms: { ...f, jobs: { ...f.jobs, [form]: { ...j, status: 'sent', how: 'hand', by: up.name, sent_at: at(0), unsure: false } } } })
  },
  async pic() { await wait(); return PIC },
  async wake() { return { ok: true } },
})
let teams = [{ team: 'h1', name: 'Practice Team', practice: true, on: true, key: { ends: '4c1d', at: at(3) }, hook: false, seen: at(0.1), clean: { upline: 6, orientation: 5, state_proof: 2 }, auto: {} }, { team: 'h2', name: 'Saint Imperial Group', practice: false, on: false, key: null, hook: false, seen: null, clean: {}, auto: {} }]
const edit = async (team, m) => { await wait(); teams = teams.map(t => (t.team === team ? { ...t, ...m(t) } : t)); return teams }
export const SAMPLE_FORMS_ADMIN = {
  async home() { await wait(); return teams }, set: (t, on) => edit(t, () => ({ on })), keyOff: t => edit(t, () => ({ key: null })), hook: t => edit(t, () => ({ hook: true })), auto: (t, k, on) => edit(t, x => ({ auto: { ...x.auto, [k]: on || undefined } })),
  async keyNew(t) { await edit(t, () => ({ key: { ends: '0000', at: at(0) } })); return { key: `fdoor_${'0'.repeat(64)}` } },
}
