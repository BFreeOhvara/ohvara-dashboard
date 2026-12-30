// P1229 — a team's handbook on the made-up portal (athenaWorld1235.mjs), for src/p1229.test.js and for talking to her by hand.
// The real words are never in this repo: they're read from a private file given with --sections (an ES module exporting SECTIONS).
//   node scripts/athenaHandbook1229.mjs --sections <file> --dir <folder> --talk <n> [--agent]   talk n of <folder>/talks.json; every
//   AI call is written to <folder>/<n>/ask-k.json and the answer is read from <folder>/<n>/answer-k.json, whoever writes it there.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { world, NOW, TZ } from './athenaWorld1235.mjs'
import { handle } from '../supabase/functions/athena/core.js'

const shown = (m, code = 'P0001') => Object.assign(new Error(m), { shown: true, code })
const STOP = new Set('a an and are as at be by can do does for from get how i if in is it me my need of on or our so that the they this to want we what when who with you your'.split(' '))
const stems = s => String(s).toLowerCase().match(/[a-z0-9]+/g)?.filter(w => !STOP.has(w)).map(w => w.replace(/(ing|ed|es|s)$/, '')) || []
export const ACME = [
  { topic: 'Office', title: 'Opening a paid office', also: 'fund an office rent', leaders: true, source: 'Office Rules', link: 'https://example.com/office', dated: '2026-10-01', checked: '2026-11-01', body: 'Acme pays rent for a team office.\nYou need 8 agents and $200,000 a month as a team.\nThe owner pays the whole deposit.' },
  { topic: 'States', title: 'How many states', also: 'licenses', leaders: false, source: 'State Guide', link: null, dated: '2026-10-01', checked: '2026-11-01', body: 'You need 10 states to start.' },
]
// A made-up comp grid: two carriers, three levels.
export const GRID = { carriers: [{ name: 'Oak Life', also: ['OAK', 'United Oak'] }, { name: 'Pine Mutual', also: ['PM'] }], rows: [['Oak Life', 'Golden Years Level', 'FE', 100], ['Oak Life', 'Golden Years Graded', 'FE', 80], ['Oak Life', 'Quick Term 20', 'TL', 90], ['Pine Mutual', 'Simple IUL', 'IUL', 95], ['Pine Mutual', 'Final Promise', 'FE', 70]] }
// The same answers as migrations 393 and 409 (p1229_handbook.sql and p1229_ask_eterna.sql check the real ones). `live` = a bot reads
// the agency's pages: w.bot is what the database would say to her question, w.woke what really went out to the bot.
export function withHandbook(w, { sections = ACME, leads = true, agency = 'Acme', ask_who = 'Dana', live = false, numbers = false, level = 80 } = {}) {
  const l = structuredClone(sections); const may = l.filter(s => leads || !s.leaders); const was = {}; w.missed = []; const row = t => l.find(s => s.title.toLowerCase() === String(t).trim().toLowerCase())
  Object.assign(w.RPC, {
    handbook_mine: () => ({ team: 'Saint Imperial', agency, ask_who, leads, ...(live ? { live } : {}), ...(numbers ? { numbers } : {}), topics: Object.entries(Object.groupBy(may, s => s.topic)).map(([topic, x]) => ({ topic, titles: x.map(s => s.title) })) }),
    handbook_talk: ({ p_msg }) => w.messages.filter(m => m.id !== p_msg).slice(-24).map(m => ({ ...structuredClone(m), settled: Object.fromEntries((m.cards || []).filter(c => c.action_id).map(c => [c.action_id, w.actions[c.action_id]?.status])) })),
    handbook_read: ({ p_titles, p_words }) => {
      const pick = (p_titles || []).map(row).filter(Boolean); const q = new Set(stems(p_words)); const score = s => { const a = new Set(stems(`${s.title} ${s.also}`)); const b = new Set(stems(s.body)); return [...q].reduce((n, x) => n + (a.has(x) ? 3 : b.has(x) ? 1 : 0), 0) }
      const more = l.filter(s => !pick.includes(s)).map(s => [score(s), s]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, s]) => s); const hit = [...pick, ...more]
      return { sections: hit.filter(s => leads || !s.leaders).slice(0, 6).map(s => ({ title: s.title, body: s.body, from: s.source, link: s.link, document_date: s.dated, last_checked: s.checked, ...(s.leaders ? { leaders_only: true } : {}) })), held: leads ? 0 : [...pick, more[0]].filter(s => s?.leaders).length }
    },
    handbook_one: ({ p_title }) => { if (!leads) throw shown('Only a Team Leader can change that', '42501'); const s = row(p_title); return s ? { id: s.title, title: s.title, body: s.body, leaders: s.leaders } : null },
    handbook_teach: ({ p_section, p_was, p_body }) => { const s = row(p_section); if (s.body !== p_was) throw shown('Someone changed that part a moment ago. Look at it again first'); const id = `was-${Object.keys(was).length}`; was[id] = [s, s.body]; s.body = p_body; w.calls.push({ fn: 'handbook_teach', p_body }); return { was: id } },
    handbook_undo: ({ p_was }) => { const [s, b] = was[p_was]; s.body = b; w.calls.push({ fn: 'handbook_undo' }); return { ok: true } },
  })
  w.ADMIN.handbook_miss = ({ p_question }) => { w.missed.push(p_question); return 'q' }
  w.RPC.my_pay_grid = ({ p_level } = {}) => {
    const lv = leads ? p_level ?? level : level; if (!lv) return { no_level: true, leads }; if (![80, 100, 110].includes(lv)) return { bad_level: true, levels: [80, 100, 110] }
    return { level: lv, own: lv === level, leads, ...(p_level != null && p_level !== lv ? { not_theirs: true } : {}), read: '2026-12-20', carriers: w.grid.carriers, rows: w.grid.rows.map(([c, p, t, pct]) => ({ c, p, t, pct: pct + lv - 80, from: '2026-12-01' })) }
  }
  w.RPC.my_eterna = () => w.eterna; w.grid = GRID; w.eterna = null; w.asks = []; w.woke = []; w.up = true
  w.bot = () => ({ asked: true, id: 'q1', wake: { url: 'https://bot.example/hook', key: 'secret-hook-key' } })
  w.ADMIN.handbook_ask = a => { w.asks.push(a.p_question); return w.bot(a) }
  w.ADMIN.handbook_late = () => 'today at 6:00 PM'; w.ADMIN.handbook_refresh = () => ({ asked: true, id: 'r1', wake: { url: 'https://bot.example/hook', key: 'secret-hook-key' } })
  w.ctx.wake = async (url, key, what) => { w.woke.push([url, key, what]); return w.up }
  w.sections = l; return w
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = k => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null }
  const { SECTIONS } = await import(pathToFileURL(arg('sections')).href); const dir = arg('dir'); const n = arg('talk'); const t = JSON.parse(readFileSync(`${dir}/talks.json`, 'utf8'))[Number(n) - 1]; const at = `${dir}/${n}`; mkdirSync(at, { recursive: true })
  const lead = !process.argv.includes('--agent') && t.as !== 'agent'; const w = withHandbook(world({ tracker: lead, ideas: lead ? [] : null }), { sections: SECTIONS, leads: lead, agency: 'Eterna', ask_who: 'Michelle' }); if (t.people && w.team) t.people.forEach(p => w.team.people?.push?.(p))
  let k = 0; const call = async body => {
    k++; writeFileSync(`${at}/ask-${k}.json`, JSON.stringify(body, null, 1))
    const f = `${at}/answer-${k}.json`; const t0 = Date.now(); while (!existsSync(f)) if (Date.now() - t0 > 9e5) process.exit(2); else await new Promise(r => setTimeout(r, 300)); await new Promise(r => setTimeout(r, 100)); const a = JSON.parse(readFileSync(f, 'utf8')); return { stop_reason: a.some(c => c.type === 'tool_use') ? 'tool_use' : 'end_turn', content: a.map((c, i) => (c.type === 'tool_use' ? { id: `t${k}-${i}`, ...c } : c)), usage: { input_tokens: 0, output_tokens: 0 } }
  }
  const log = []; for (const text of t.says) { const from = w.messages.length; await handle({ action: 'say', text, page: { key: 'p-team' }, tz: TZ }, { ...w.ctx, now: NOW, call }); const m = w.messages.slice(from).filter(x => x.role === 'athena'); log.push({ them: text, athena: m.map(x => x.text).join(' '), cards: m.flatMap(x => x.cards) }); writeFileSync(`${at}/talk.json`, JSON.stringify({ ...t, log, missed: w.missed, errors: w.errors, calls: k }, null, 1)) }
  writeFileSync(`${at}/done`, 'yes'); process.exit(0)
}
