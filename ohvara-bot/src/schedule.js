// P1199 — the leaderboard posts: when they're due (Central time), the windows they cover, and how they look.
// Pure (tested in test/schedule.test.js with a fake clock). The one place to change the times is REPORTS below
// (or BOARD_TIME=21:00 in the bot's env).
import { money } from './parse.js'

const env = k => (process.env[k] || '').trim()
export const REPORTS = {
  tz: 'America/Chicago',
  at: /^\d{1,2}:\d{2}$/.test(env('BOARD_TIME')) ? env('BOARD_TIME') : '21:00',   // daily, weekly (Sunday), monthly (last day)
  weeklyOn: 0,                                                                     // 0 = Sunday (the week is Mon–Sun)
  dailyRows: 25, topRows: 10,
}

export const BRAND = {
  name: env('DISCORD_BOT_NAME') || 'Saint Imperial',
  avatar: env('BRAND_AVATAR_URL') || 'https://saintimperialgroup.com/brand/sig-avatar.png?v=p1201',   // ?v: Discord caches by URL
  logo: env('BRAND_LOGO_URL') || 'https://saintimperialgroup.com/brand/sig-logo-full.png?v=p1201',
  espresso: 0x231B1A, roseGold: 0xB57962, champagne: 0xF2D7C8,
}

// ── Central-time calendar math (DST-safe) ───────────────────────────────────────────────────────────────────────────
const fmt = new Map()
export function local(ms, tz = REPORTS.tz) {
  if (!fmt.has(tz)) fmt.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }))
  const p = Object.fromEntries(fmt.get(tz).formatToParts(new Date(ms)).map(x => [x.type, x.value]))
  const y = +p.year, m = +p.month, d = +p.day
  return { y, m, d, h: +p.hour % 24, mi: +p.minute, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay(), date: `${p.year}-${p.month}-${p.day}` }
}
// A wall-clock time in tz → epoch ms.
export function utcOf(y, m, d, h = 0, mi = 0, tz = REPORTS.tz) {
  const want = Date.UTC(y, m - 1, d, h, mi)
  let guess = want
  for (let i = 0; i < 3; i++) {
    const l = local(guess, tz)
    const diff = want - Date.UTC(l.y, l.m - 1, l.d, l.h, l.mi)
    if (!diff) break
    guess += diff
  }
  return guess
}
const ymd = (y, m, d, add = 0) => { const t = new Date(Date.UTC(y, m - 1, d + add)); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()] }
const at = ([y, m, d]) => utcOf(y, m, d)

// The window a post covers, for the local day of `ms`: [from, to) as epoch ms.
export function windowOf(kind, ms, tz = REPORTS.tz) {
  const l = local(ms, tz)
  if (kind === 'daily') return { from: at([l.y, l.m, l.d]), to: at(ymd(l.y, l.m, l.d, 1)) }
  if (kind === 'weekly') {
    const back = (l.dow + 6) % 7                                        // days since Monday
    return { from: at(ymd(l.y, l.m, l.d, -back)), to: at(ymd(l.y, l.m, l.d, 7 - back)) }
  }
  if (kind === 'monthly') return { from: utcOf(l.y, l.m, 1), to: l.m === 12 ? utcOf(l.y + 1, 1, 1) : utcOf(l.y, l.m + 1, 1) }
  throw new Error('Unknown kind ' + kind)
}
export const isLastDay = l => ymd(l.y, l.m, l.d, 1)[2] === 1

// Which posts are due now. last: { daily, weekly, monthly } = the local date each last went out.
// Due from the set time until midnight; a missed day is not posted late the next day.
export function dueReports(ms, last = {}, cfg = REPORTS) {
  const l = local(ms, cfg.tz)
  const [hh, mm] = cfg.at.split(':').map(Number)
  if (l.h * 60 + l.mi < hh * 60 + mm) return []
  const out = []
  if (last.daily !== l.date) out.push('daily')
  if (l.dow === cfg.weeklyOn && last.weekly !== l.date) out.push('weekly')
  if (isLastDay(l) && last.monthly !== l.date) out.push('monthly')
  return out.map(kind => {
    const w = windowOf(kind, ms, cfg.tz)
    const prev = kind === 'weekly' ? windowOf('weekly', w.from - 3 * 86400000, cfg.tz) : null
    return { kind, date: l.date, ...w, prev }
  })
}

// /leaderboard day|week|month → the current window.
export const periodKind = p => ({ day: 'daily', week: 'weekly', month: 'monthly' }[p] || 'daily')

// ── How a post looks (a Discord embed) ──────────────────────────────────────────────────────────────────────────────
const MEDAL = ['🥇', '🥈', '🥉']
const dealsWord = n => `${n} ${n === 1 ? 'deal' : 'deals'}`
const day = (ms, opts) => new Date(ms).toLocaleDateString('en-US', { timeZone: REPORTS.tz, ...opts })

export function periodTitle(kind, from, to) {
  if (kind === 'daily') return `Daily leaderboard · ${day(from, { weekday: 'long', month: 'short', day: 'numeric' })}`
  if (kind === 'weekly') return `Weekly leaderboard · ${day(from, { month: 'short', day: 'numeric' })} – ${day(to - 3600000, { month: 'short', day: 'numeric' })}`
  return `Monthly leaderboard · ${day(from, { month: 'long', year: 'numeric' })}`
}

function change(now, before) {
  const d = now - before
  if (!before && !now) return '➖ Same as last week ($0)'
  if (!before) return `📈 Up ${money(d)} AP on last week ($0)`
  const pct = Math.round((d / before) * 100)
  if (d === 0) return '➖ Same as last week'
  return `${d > 0 ? '📈 Up' : '📉 Down'} ${money(Math.abs(d))} AP on last week (${d > 0 ? '+' : '−'}${Math.abs(pct)}%)`
}

// board / prev: team_board_range results. → a Discord embed object.
export function reportEmbed({ kind, board, prev = null, from, to, now = Date.now(), preview = false }) {
  const rows = board?.rows || []
  const total = board?.total || { ap: 0, deals: 0 }
  const lines = []
  if (!rows.length) lines.push('_No approved deals yet._')
  for (const r of rows) lines.push(`${MEDAL[r.rank - 1] || `**${r.rank}.**`} **${r.name}** · ${money(r.ap)} AP · ${dealsWord(Number(r.deals) || 0)}`)
  lines.push('', `**Team total:** ${money(total.ap)} AP · ${dealsWord(Number(total.deals) || 0)}`)
  if (kind === 'weekly' && prev) lines.push(change(Number(total.ap) || 0, Number(prev.total?.ap) || 0))
  if (rows.length && kind === 'daily') lines.push(`👑 Top closer today: **${rows[0].name}**`)
  if (rows.length && kind === 'monthly') lines.push(`👑 Top closer of the month: **${rows[0].name}**`)
  const asOf = new Date(now).toLocaleString('en-US', { timeZone: REPORTS.tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return {
    title: `🏆 ${periodTitle(kind, from, to)}`,
    description: lines.join('\n').slice(0, 4000),
    color: BRAND.roseGold,
    thumbnail: { url: BRAND.logo },
    footer: { text: `${preview ? `So far, as of ${asOf} CT · ` : ''}Approved deals only · each sale counted once · Central time`, icon_url: BRAND.avatar },
    timestamp: new Date(now).toISOString(),
  }
}

// ── Leaders' texts ──────────────────────────────────────────────────────────────────────────────────────────────────
export const numberText = ends => (/^\d{4}$/.test(String(ends || '')) ? `(•••) •••-${ends}` : '(hidden number)')

// The alert for a deal from a number with no name.
export function unnamedText(w) {
  const what = [money(w.ap) + ' AP', w.carrier].filter(Boolean).join(' · ')
  return `🆕 **New deal from an unnamed number** ${numberText(w.ends)} — ${what}. Who is this?`
}

// P1205: the alert for a number still without a name 48 h after name alerts went on. w: { ends, deals, ap, wa_name }.
export function lateUnnamedText(w) {
  const n = Number(w.deals) || 0
  const wa = w.wa_name ? ` (WhatsApp: ${String(w.wa_name).slice(0, 40)})` : ''
  return `🆕 **No name yet after 48 hours:** ${numberText(w.ends)}${wa} · ${dealsWord(n)}${Number(w.ap) > 0 ? ` · ${money(w.ap)} AP` : ''}. Who is this?`
}

// The 9 PM line listing numbers that still have no name. people: team_wa_people rows.
export function stillUnnamedText(people, link) {
  const need = (people || []).filter(p => !p.named && !p.agent && Number(p.deals) > 0)
  if (!need.length) return null
  const list = need.slice(0, 15).map(p => `${numberText(p.ends)} (${dealsWord(Number(p.deals))})`).join(', ')
  return `⏰ **Still no name:** ${list}${need.length > 15 ? ` and ${need.length - 15} more` : ''}. Tap **Add name** on their alert, use /name, or send them ${link}`
}

// /names: the leaders' roster (an embed). people: team_wa_people rows.
export function rosterEmbed(people, link) {
  const all = people || []
  const need = all.filter(p => !p.named && !p.agent && Number(p.deals) > 0)
  const by = p => (p.agent ? 'Ohvara agent' : !p.named ? 'no name yet' : p.named_via === 'leader' ? `named by ${p.named_by_name || 'a leader'}` : 'named by self')
  const name = p => p.real_name || p.agent || `Unnamed${p.wa_name ? ` (WhatsApp: ${p.wa_name})` : ''}`
  const line = p => `• **${name(p)}** · ${p.ends ? `…${p.ends}` : 'hidden number'} · ${dealsWord(Number(p.deals_month) || 0)} this month · ${by(p)}`
  const lines = []
  if (need.length) lines.push(`**Needs a name (${need.length})**`, ...need.slice(0, 15).map(line), '')
  const rest = all.filter(p => !need.includes(p))
  lines.push(`**Roster (${rest.length})**`, ...(rest.length ? rest.slice(0, 30).map(line) : ['_Nobody yet._']))
  if (rest.length > 30) lines.push(`…and ${rest.length - 30} more (full list on the Ohvara Team page)`)
  lines.push('', `Send new agents ${link} to add their name.`)
  return { title: 'WhatsApp roster', description: lines.join('\n').slice(0, 4000), color: BRAND.roseGold, thumbnail: { url: BRAND.logo } }
}
