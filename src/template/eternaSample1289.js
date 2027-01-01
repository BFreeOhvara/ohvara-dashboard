// P1289 — made-up people for the Agents page with Eterna on (?eterna=on): 47 who came in by themselves, with their policies, and what the
// sample team submitted. &lots=1 has 300 of them. In memory only; nothing is saved.
const DAY = 86400000
const iso = n => new Date(Date.now() - n * DAY).toLocaleDateString('en-CA')
const FIRST = 'Abel Bree Cody Dara Emil Faye Glen Hope Ivan Joy Kurt Lena Miles Nora Otis Paige Quinn Rosa Seth Tess Uriel Vera Wade Xena'.split(' ')
const LAST = 'Ashby Birch Crane Dunmore Ellery Fairbanks Goodwin Holt Ingram Jarvis Kell Lowe Mercer Norwood Oakes Pryor Quimby Rowe Sutter Tully Underhill Vance Whitlock'.split(' ')
const CARS = ['Americo', 'Corebridge', 'Foresters', 'Mutual of Omaha', 'TransAmerica', 'Ethos', 'North American', 'Aetna']
const PRODUCT = ['Eagle Premier', 'SimpliNow Legacy', 'PlanRight', 'Living Promise', 'Express Solution', 'Whole Life', 'Final Expense', 'Accendo']
const STATES = 'TX FL GA OH PA NC AZ TN MO IN AL SC LA KY OK'.split(' ')
const WORDS = [['ok', 'EFF PAID'], ['ok', 'EFF PAID'], ['underwriting', 'UW IN PROCESS'], ['approved', 'UW APPROVED'], ['ok', 'EFF PAID'], ['lapsed', 'EFF RCB'], ['missed', 'EFF MISSED'], ['underwriting', 'UW ACTION NEEDED'], ['declined', 'UW DECLINED'], ['lapsed', 'EFF CANCELLED']]
const CLIENT = ['Lee', 'Rosa', 'Theo', 'Uma', 'Vic', 'Pat', 'Sam', 'Kim', 'Jo', 'Al']
const book = (id, seed, days) => days.map((d, i) => { const k = seed * 7 + i * 3, [cls, word] = WORDS[(seed + i) % 10]; return { id: `${id}-${i}`, first: CLIENT[k % 10], last1: 'ABCDEFGHKLMNPRSTW'[k % 17], carrier: CARS[k % 8], product: PRODUCT[k % 8], word, cls, ap: 480 + ((k * 137) % 1900), sold: iso(d), since: iso(Math.max(0, d - 4)) } })
const spread = (seed, n, from, step) => Array.from({ length: n }, (_, i) => from + i * step + (seed % 5))

function make(count) {
  const list = Array.from({ length: count }, (_, i) => {
    const name = i === 46 ? 'Eli Park' : i === 21 ? 'Abel Ashby' : `${FIRST[i % 24]} ${LAST[(i * 5 + Math.floor(i / 24)) % 23]}`, id = `et${i}`
    const kind = i < 9 ? 'sells' : i < 13 ? 'onboards' : i < 24 ? 'sold' : i < 40 ? 'contracts' : i < 44 ? 'old' : i === 44 ? 'gone' : i === 45 ? 'invalid' : 'contracts'
    const days = kind === 'sells' ? spread(i, 2 + (i % 5), 2 + i * 3, 11) : kind === 'sold' ? spread(i, 1 + (i % 3), 70 + i, 24) : kind === 'gone' ? [140, 171] : []
    const done = kind === 'onboards' || kind === 'invalid' ? 0 : 6 + (i % 7), sent = kind === 'contracts' && i % 3 === 0 ? 2 : kind === 'onboards' ? 3 : 0
    const status = kind === 'onboards' ? ['Needs Agent Correction', 'DocuSign Sent to Agent', 'Apps Submitted to Carriers', 'Awaiting Carrier Questions'][i - 9] : kind === 'invalid' ? 'Invalid' : kind === 'old' ? 'Pending Agent Action' : null
    const pol = book(id, i + 1, days), at = status ? iso(kind === 'onboards' ? 27 + i : 120) : null // P1301: with a move in the last 30 days they'd be on the list by themselves
    return { id, name, npn: kind === 'onboards' && i % 2 ? null : `2009${String(1000 + i)}`, email: i % 4 === 1 ? null : `${name.toLowerCase().replace(' ', '.')}${i}@example.com`, step: days.length ? 'selling' : 'contracting', program: 'Spark', at, status,
      done, sent, part: i === 24 ? ['Mutual of Omaha'] : i === 25 ? ['Foresters'] : undefined, no: kind === 'contracts' && i % 4 === 2 ? 2 : 0, sold: pol.length ? pol[0].sold : null, gone: kind === 'gone' ? iso(1) : null, only: kind === 'onboards' || kind === 'invalid' || kind === 'old' || undefined, close: kind === 'sells' ? 9 + (i * 5) % 17 : null, m3: kind === 'sells' ? 70 + (i * 7) % 25 : null, pol,
      moved: kind === 'invalid' ? null : [pol[0]?.sold, at].filter(Boolean).sort().at(-1) || null, st: kind === 'onboards' ? null : STATES.slice(0, 5 + (i % 10)) }
  })
  const team = { t3: spread(3, 3, 15, 20), t8: spread(1, 6, 1, 9), t15: spread(0, 14, 0, 6), t16: spread(2, 4, 2, 13), a2: spread(1, 7, 0, 10), a3: spread(2, 4, 2, 16), a4: spread(4, 11, 0, 7), w1: spread(3, 3, 0, 12) }
  return { came: list.length, list, team: Object.fromEntries(Object.entries(team).map(([id, days], i) => [id, book(id, i + 30, days)])), gone: { a3: iso(2) }, fresh: [] }
}
let S = null
const get = () => (S ||= make(/[?&]lots=1/.test(globalThis.location?.search || '') ? 300 : 47))
const month = d => String(d).slice(0, 7)
const lastMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toLocaleDateString('en-CA').slice(0, 7) }
const sums = pol => { const t = f => { const l = pol.filter(f); return [l.length, l.reduce((s, x) => s + x.ap, 0)] }, m = iso(0).slice(0, 7), l = lastMonth(); return [...t(x => month(x.sold) === m), ...t(x => month(x.sold) === l), ...t(() => true)] }
export function sampleEterna() {
  const s = get(), subs = Object.fromEntries([...s.list.map(p => [p.id, p.pol]), ...Object.entries(s.team)].filter(([, l]) => l.length).map(([id, l]) => [id, sums(l)]))
  const all = Object.values(subs).reduce((t, x) => t.map((v, i) => v + x[i]), [0, 0, 0, 0, 0, 0])
  return { today: iso(0), list: true, read: new Date(Date.now() - 2 * 3600000).toISOString(), sums: { month: all.slice(0, 2), last: all.slice(2, 4), all: all.slice(4) }, off: { month: 0, last: 0, all: 0 }, subs, gone: s.gone, fresh: s.fresh, came: s.came,
    people: s.list.map(({ st, no, pol, ...p }) => { const cars = carsOf({ ...p, no }), of = (...w) => cars.filter(c => w.includes(c.status)).length; return { ...p, done: of('Completed'), sent: of('Sent to Producer', 'Sent to Carrier'), states: st?.length || 0, sold: pol[0]?.sold || null } }) }
}
const wait = () => new Promise(r => setTimeout(r, 200))
const carsOf = p => { if (!p) return []; const l = CARS.filter(n => !p.part?.includes(n)).slice(0, Math.min(8, p.done + p.sent + p.no)); return [...l.map((name, i) => ({ name, status: i < p.sent ? (i % 2 ? 'Sent to Producer' : 'Sent to Carrier') : i < p.sent + p.no ? (i % 2 ? 'Not Started' : 'Rejected') : 'Completed', at: iso(9 + i) })), ...(p.part || []).map(name => ({ name, status: 'Partial', at: iso(12) }))] }, statsOf = p => (p?.close != null ? { close: p.close, m3: p.m3 } : null)
// changed() draws the page again; join(p) puts somebody on the team's list, out(id) takes them back.
export const sampleEternaApi = ({ changed, join, out }) => ({
  async person(id) {
    await wait(); const s = get(), p = s.list.find(x => x.id === id)
    return { id, quiet: !!p, carriers: carsOf(p), states: p?.st || null, program: p?.program || null, stats: statsOf(p), eterna: p?.status ? { status: p.status, at: p.at } : null, upline: p?.status ? 'Marcus Taylor' : null,
      packet: p?.status ? { st: p.status, at: p.at, ...(p.status === 'Needs Agent Correction' ? { fix: 'Your E&O certificate has run out. Send the new one.', asked: p.at } : {}) } : null,
      calls: null, npn: p?.npn || null, email: p?.email || null, gone: p?.gone || null, since: new Date(Date.now() - 3 * 3600000).toISOString(), policies: p?.pol || s.team[id] || [], log: p ? [{ at: new Date(Date.now() - 3 * 3600000).toISOString(), by: null, text: 'Came in from Eterna' }] : null }
  },
  async set(id, what) {
    await wait(); const s = get(), p = s.list.find(x => x.id === id)
    if (what === 'quiet') { s.list = [...s.list, s.was[id]]; delete s.team[id]; s.fresh = s.fresh.filter(x => x !== id); out(id) }
    else { s.list = s.list.filter(x => x.id !== id); if (what === 'follow') { s.was = { ...s.was, [id]: p }; s.team[id] = p.pol; s.fresh = [...s.fresh, id]; join({ ...p, carriers: carsOf(p), stats: statsOf(p) }) } }
    changed(); return { ok: true, id }
  },
  async seen() { await wait(); get().came = null; changed() },
})
export const sampleSame = (id, other, yes) => { const s = get(), p = s.list.find(x => x.id === id); if (!p) return false; if (yes) { s.list = s.list.filter(x => x !== p); s.team[other] = [...(s.team[other] || []), ...p.pol] } else p.not_same = [...(p.not_same || []), other]; return true }
