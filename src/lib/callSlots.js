import { inferTimezoneFromState, zonedTimeToUtcIso, SELECTABLE_TIMEZONES, SPLIT_STATES, US_STATES, timezoneAbbr } from './timezones.js'
import { canTakeCalls } from './trainingGate.js'

// P854 — the one place for booking-time rules. Every picker (an agent's Book a call, a VA's booking, callback or
// Move, Pass on) reads these; nothing re-implements them.
//   1. Zones. A call time is picked on the client's clock. The client's zone comes from their state, and from the
//      city in a state that spans two zones. When it can't be told, zoneOf() says null and the booker picks the zone
//      (ZONE_CHOICES). Never a guess.
//   2. Instants. A booking is stored as one UTC instant plus the client's IANA zone, never a bare clock time. Every
//      calendar places it by that instant in the viewer's own zone. Intl does the zone maths, so DST and Arizona are
//      right on every date.
//   3. VA gap. A VA never has two calls whose starts are under 30 minutes apart. A slot is open when at least one VA
//      on shift then (not off) is free; the usual VA first, else the lightest free one; nobody free = Taken.
//   4. Agent calendar. Appointments on one agent can't overlap: nothing within the agent's appointment length plus
//      buffer of another, and (P894) never within 30 minutes of another booked call, whatever the length setting. A VA
//      or the AI can't book inside that gap: the picker greys it out and the server refuses it (migration p894).
// Sample data runs this in the browser only; the backend (P848/P852) must enforce the same rule on the server.

export const GAP_MIN = 30
export const DEFAULT_APPT_MIN = 30
export const SHIFT_MIN = { start: 8 * 60, end: 18 * 60 } // the VA shift, 8 AM to 6 PM on the VA's own clock
export const ZONE_CHOICES = SELECTABLE_TIMEZONES

const ET = 'America/New_York', CT = 'America/Chicago', MT = 'America/Denver', PT = 'America/Los_Angeles'
const AZ = 'America/Phoenix', BOISE = 'America/Boise', IND = 'America/Indiana/Indianapolis', DET = 'America/Detroit'
const AKT = 'America/Anchorage', ADAK = 'America/Adak'
const list = s => s.split(',').map(x => x.trim())

// Cities in the states that span two zones, by zone. A city not listed here is looked up (findZone), then picked.
const CITY_ZONES = {
  TX: {
    [MT]: list('el paso, socorro, horizon city, anthony, canutillo, clint, fabens, san elizario, sierra blanca, dell city'),
    [CT]: list('houston, dallas, austin, san antonio, fort worth, arlington, corpus christi, plano, laredo, lubbock, irving, garland, frisco, mckinney, amarillo, grand prairie, brownsville, killeen, pasadena, mesquite, mcallen, waco, denton, midland, odessa, round rock, tyler, beaumont, abilene, sugar land, college station, san angelo, wichita falls, edinburg, league city, allen, conroe, temple, georgetown, pflugerville, new braunfels, the woodlands, katy, pearland, carrollton, richardson, lewisville, longview, san marcos, harlingen, victoria, texarkana, galveston, bryan, cedar park, leander'),
  },
  FL: {
    [CT]: list('pensacola, panama city, panama city beach, fort walton beach, destin, crestview, navarre, milton, niceville, marianna, defuniak springs, gulf breeze, pace, lynn haven, chipley, bonifay'),
    [ET]: list('miami, tampa, orlando, jacksonville, tallahassee, st petersburg, hialeah, fort lauderdale, port st lucie, cape coral, pembroke pines, hollywood, gainesville, coral springs, clearwater, palm bay, lakeland, west palm beach, pompano beach, boca raton, sarasota, fort myers, naples, daytona beach, ocala, kissimmee, melbourne, deltona, miami beach, delray beach, boynton beach, largo, homestead, sanford, bradenton, port charlotte, the villages, apalachicola, key west, brandon, riverview, wesley chapel, spring hill, palm coast, port orange, winter haven, st augustine, vero beach, jupiter'),
  },
  TN: {
    [ET]: list('knoxville, chattanooga, johnson city, kingsport, bristol, oak ridge, cleveland, morristown, maryville, gatlinburg, sevierville, athens, elizabethton, greeneville, pigeon forge, farragut'),
    [CT]: list('nashville, memphis, clarksville, murfreesboro, franklin, jackson, smyrna, brentwood, hendersonville, collierville, bartlett, columbia, spring hill, gallatin, lebanon, cookeville, mount juliet, germantown, dyersburg, tullahoma, shelbyville, union city, paris, crossville'),
  },
  KY: {
    [ET]: list('louisville, lexington, frankfort, covington, richmond, georgetown, florence, elizabethtown, ashland, nicholasville, pikeville, winchester, danville, independence, erlanger, berea, somerset, hazard, london, morehead, shelbyville'),
    [CT]: list('bowling green, owensboro, paducah, hopkinsville, henderson, madisonville, murray, glasgow, mayfield, russellville, princeton, fort campbell'),
  },
  IN: {
    [CT]: list('gary, hammond, east chicago, merrillville, valparaiso, portage, crown point, michigan city, la porte, laporte, evansville, newburgh, mount vernon, boonville, schererville, highland, munster, hobart, chesterton, lake station'),
    [IND]: list('indianapolis, fort wayne, south bend, carmel, fishers, bloomington, lafayette, west lafayette, muncie, terre haute, kokomo, anderson, noblesville, greenwood, elkhart, mishawaka, columbus, richmond, jeffersonville, new albany, westfield, zionsville, plainfield, brownsburg, marion, goshen, jasper, vincennes'),
  },
  ND: {
    [MT]: list('dickinson, bowman, beach, hettinger, belfield, mott, new england, killdeer, medora, richardton'),
    [CT]: list('fargo, bismarck, grand forks, minot, williston, mandan, jamestown, west fargo, wahpeton, devils lake, valley city, grafton, watford city'),
  },
  SD: {
    [MT]: list('rapid city, spearfish, sturgis, belle fourche, hot springs, lead, deadwood, custer, box elder, lemmon'),
    [CT]: list('sioux falls, aberdeen, brookings, watertown, mitchell, yankton, pierre, huron, vermillion, brandon, madison, harrisburg, tea'),
  },
  NE: {
    [MT]: list('scottsbluff, gering, sidney, alliance, chadron, ogallala, kimball, mitchell'),
    [CT]: list('omaha, lincoln, bellevue, grand island, kearney, fremont, hastings, norfolk, north platte, columbus, papillion, la vista, south sioux city, beatrice, lexington, york, mccook'),
  },
  KS: {
    [MT]: list('goodland, sharon springs, tribune, syracuse'),
    [CT]: list('wichita, overland park, kansas city, olathe, topeka, lawrence, shawnee, manhattan, lenexa, salina, hutchinson, leavenworth, garden city, dodge city, hays, emporia, liberal, derby, gardner, junction city, pittsburg, newton, great bend, colby'),
  },
  ID: {
    [PT]: list("coeur d'alene, coeur dalene, lewiston, moscow, post falls, sandpoint, hayden, rathdrum, grangeville, bonners ferry, kellogg, orofino"),
    [BOISE]: list('boise, meridian, nampa, idaho falls, pocatello, caldwell, twin falls, eagle, kuna, rexburg, blackfoot, mountain home, ammon, burley, jerome, chubbuck, star, hailey, salmon, emmett, rupert, payette'),
  },
  OR: {
    [MT]: list('ontario, nyssa, vale, jordan valley, adrian'),
    [PT]: list('portland, salem, eugene, gresham, hillsboro, beaverton, bend, medford, springfield, corvallis, albany, tigard, lake oswego, keizer, grants pass, oregon city, mcminnville, redmond, tualatin, west linn, woodburn, roseburg, klamath falls, pendleton, baker city, la grande, astoria, coos bay, hood river, the dalles'),
  },
  AZ: {
    // The Navajo Nation keeps DST; the rest of Arizona (the Hopi lands inside it too) doesn't.
    [MT]: list('window rock, tuba city, chinle, kayenta, ganado, fort defiance, many farms, shonto, st michaels, lukachukai, dennehotso, rough rock, pinon, kaibeto'),
    [AZ]: list('phoenix, tucson, mesa, chandler, gilbert, glendale, scottsdale, peoria, tempe, surprise, yuma, avondale, goodyear, flagstaff, buckeye, lake havasu city, casa grande, maricopa, sierra vista, prescott, prescott valley, bullhead city, apache junction, marana, el mirage, kingman, queen creek, oro valley, sahuarita, page, holbrook, winslow, show low, sedona, payson, nogales, douglas, fountain hills, cottonwood, sun city, green valley, second mesa, kykotsmovi'),
  },
  MI: {
    [CT]: list('menominee, iron mountain, ironwood, iron river, kingsford, norway, bessemer, wakefield'),
    [DET]: list('detroit, grand rapids, warren, sterling heights, ann arbor, lansing, flint, dearborn, livonia, troy, westland, farmington hills, kalamazoo, wyoming, southfield, rochester hills, taylor, pontiac, novi, royal oak, battle creek, saginaw, kentwood, east lansing, portage, midland, muskegon, holland, bay city, jackson, marquette, sault ste marie, traverse city, escanaba'),
  },
  NV: {
    [MT]: list('west wendover, jackpot, owyhee'),
    [PT]: list('las vegas, henderson, reno, north las vegas, sparks, carson city, fernley, elko, mesquite, boulder city, fallon, winnemucca, pahrump, ely'),
  },
  AK: {
    [ADAK]: list('adak, atka, nikolski'),
    [AKT]: list('anchorage, fairbanks, juneau, wasilla, sitka, ketchikan, kenai, kodiak, bethel, palmer, homer, soldotna, nome, valdez, utqiagvik, barrow, unalaska, dutch harbor'),
  },
}
const normCity = c => String(c || '').toLowerCase().replace(/\./g, '').replace(/\bsaint\b/g, 'st').replace(/\s+/g, ' ').trim()
const CITY_INDEX = Object.fromEntries(Object.entries(CITY_ZONES).map(([st, byZone]) => [st, new Map(Object.entries(byZone).flatMap(([tz, cities]) => cities.map(c => [normCity(c), tz])))]))
const STATE_CODES = new Set(US_STATES.map(s => s.code))

// The client's IANA zone from their state (+ city in a split state), or null when it can't be told: an unknown
// state, a split state with no city, or a city that isn't listed (look it up with findZone, else the booker picks).
export function zoneOf(state, city) {
  const code = String(state || '').trim().toUpperCase()
  if (!STATE_CODES.has(code)) return null
  if (!SPLIT_STATES.has(code)) return inferTimezoneFromState(code)
  return CITY_INDEX[code]?.get(normCity(city)) || null
}

// zoneOf, then the geocoder (strict: a miss is null, not the state's usual zone). `lookup` is the network step,
// passed in so this file stays free of fetch (lib/timezones resolveClientTimezone with { strict: true }).
export async function findZone(state, city, lookup) {
  const hit = zoneOf(state, city)
  if (hit || !lookup) return hit
  const code = String(state || '').trim().toUpperCase()
  if (!SPLIT_STATES.has(code) || !String(city || '').trim()) return null
  try { return (await lookup(city, code)) || null } catch { return null }
}

// ── Instants ──────────────────────────────────────────────────────────────────────────────────────────────────
const to24 = clock => {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(String(clock || '').trim())
  if (!m) return null
  const h = (Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0)
  return `${String(h).padStart(2, '0')}:${m[2]}`
}
export const clockLabel = min => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
export const clockMin = clock => { const t = to24(clock); if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m }
// '8:00 AM', '8:30 AM', … every `step` minutes from `from` up to and including `to` (minutes after midnight).
export const clocksBetween = (from, to, step = 30) => { const out = []; for (let m = from; m <= to; m += step) out.push(clockLabel(m)); return out }

// The UTC instant (ISO) of `clock` on `date` (YYYY-MM-DD) on the clock of `tz`.
export function instantOf(date, clock, tz) {
  const t = to24(clock)
  if (!date || !t || !tz) return null
  return zonedTimeToUtcIso(`${date}T${t}`, tz)
}
const fmts = new Map()
const fmt = (tz, opts) => {
  const key = `${tz}|${JSON.stringify(opts)}`
  if (!fmts.has(key)) fmts.set(key, new Intl.DateTimeFormat(opts.locale || 'en-US', { timeZone: tz, ...opts, locale: undefined }))
  return fmts.get(key)
}
export const clockOf = (iso, tz) => fmt(tz, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(/\s/g, ' ')
export const dateOf = (iso, tz) => fmt(tz, { locale: 'en-CA', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
// 'Tue, Dec 29' on that clock (P1274: the real day and month in every confirmation).
export const dayWords = (iso, tz) => (iso && tz ? fmt(tz, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(iso)) : '')
export const minuteOf = (iso, tz) => clockMin(clockOf(iso, tz))
export const zoneAbbr = (tz, iso = Date.now()) => {
  const short = timezoneAbbr(tz)
  if (short && short !== tz) return short
  return fmt(tz, { timeZoneName: 'short', hour: 'numeric' }).formatToParts(new Date(iso)).find(p => p.type === 'timeZoneName')?.value || tz
}
const sameClock = (iso, a, b) => a === b || (clockOf(iso, a) === clockOf(iso, b) && dateOf(iso, a) === dateOf(iso, b))

// The picker's two lines: "3:00 PM ET, client's time (Tampa, FL)" and, when the booker's clock differs,
// "That's 2:00 PM CT for you".
export function timeLines(iso, clientTz, viewerTz, place = '') {
  if (!iso || !clientTz) return { client: '', mine: '' }
  const client = `${clockOf(iso, clientTz)} ${zoneAbbr(clientTz, iso)}, client's time${place ? ` (${place})` : ''}`
  const mine = viewerTz && !sameClock(iso, clientTz, viewerTz) ? `That's ${clockOf(iso, viewerTz)} ${zoneAbbr(viewerTz, iso)} for you` : ''
  return { client, mine }
}
// A calendar block's time: the viewer's clock, with the client's beside it when they differ ("2:00 PM · client 3:00 PM ET").
export function blockTime(iso, viewerTz, clientTz) {
  const mine = clockOf(iso, viewerTz)
  return clientTz && !sameClock(iso, viewerTz, clientTz) ? `${mine} · client ${clockOf(iso, clientTz)} ${zoneAbbr(clientTz, iso)}` : mine
}

// ── The VA rule ───────────────────────────────────────────────────────────────────────────────────────────────
const ms = iso => new Date(iso).getTime()
export const startsTooClose = (a, b, gap = GAP_MIN) => Math.abs(ms(a) - ms(b)) < gap * 60e3

// Is this VA free at `iso`: no other call of theirs (calls: [{ id, va_id, iso }]) starts under 30 minutes away.
export const vaFree = (vaId, iso, calls, exceptId = null) => !calls.some(k => k.va_id === vaId && k.id !== exceptId && k.iso && startsTooClose(k.iso, iso))
// Is `iso` inside this VA's shift on their own clock (va.tz)?
export const inShift = (iso, tz, shift = SHIFT_MIN) => { const m = minuteOf(iso, tz); return m >= shift.start && m < shift.end }

// Who takes a call at `iso`: team = the VAs on the rota then ([{ id, name, tz, off }], or iso => that list).
// The usual VA (prefer) when they're free, else the free VA with the lightest load (rota order on a tie), else null.
// skip = VA ids that can't take it (Pass on skips yourself). P936: a VA still in training (trained: false) never does.
export function freeVa({ iso, team, calls = [], prefer = null, exceptId = null, load = () => 0, skip = [] }) {
  const crew = (typeof team === 'function' ? team(iso) : team) || []
  const ok = crew.filter(v => canTakeCalls(v) && !v.off && !skip.includes(v.id) && inShift(iso, v.tz || CT) && vaFree(v.id, iso, calls, exceptId))
  if (!ok.length) return null
  const mine = ok.find(v => v.id === prefer)
  if (mine) return mine
  return ok.slice().sort((a, b) => load(a.id, iso) - load(b.id, iso) || crew.indexOf(a) - crew.indexOf(b))[0]
}

// The slot list for a VA call on the client's `date`: [{ clock, iso, va, open, why }] where why = 'taken' (VAs are
// on shift but all busy) or 'off' (nobody is on shift then). Only open slots can be picked.
export function vaSlots({ date, clocks, clientTz, team, calls = [], prefer = null, exceptId = null, load, skip = [] }) {
  if (!clientTz) return []
  return clocks.map(clock => {
    const iso = instantOf(date, clock, clientTz)
    const crew = ((typeof team === 'function' ? team(iso) : team) || []).filter(v => canTakeCalls(v) && !v.off && !skip.includes(v.id) && inShift(iso, v.tz || CT))
    const va = crew.length ? freeVa({ iso, team: crew, calls, prefer, exceptId, load }) : null
    return { clock, iso, va, open: !!va, why: va ? null : crew.length ? 'taken' : 'off' }
  })
}

// ── Auto-booking (P907) ───────────────────────────────────────────────────────────────────────────────────────
// Every VA call is booked by the system: the next open slot inside the client's preferred window, on the client's
// clock, with a VA on shift who is free (the rule above). Windows are client time; the VA shift still decides what's
// open, so an evening slot for a West Coast client can fall outside every shift (then the next open time any window).
export const WINDOWS = {
  morning: { key: 'morning', label: 'Morning', from: 8 * 60, to: 12 * 60 },
  afternoon: { key: 'afternoon', label: 'Afternoon', from: 12 * 60, to: 17 * 60 },
  evening: { key: 'evening', label: 'Evening', from: 17 * 60, to: 20 * 60 },
}
export const DEFAULT_WINDOW = 'afternoon'
// 'Mornings', 'Evening', 'afternoon' → the window key; anything else → null.
export function windowKey(w) {
  const t = String(w || '').toLowerCase()
  return Object.keys(WINDOWS).find(k => t.includes(k)) || null
}
// The window a call goes in: the one the agent or client picked, else the one they answered in before, else afternoon.
export const preferredWindow = (picked, answeredIn) => windowKey(picked) || windowKey(answeredIn) || DEFAULT_WINDOW
// Which window a clock time on the client's clock falls in (for "answered in"), or null outside all three.
export function windowOfMinute(m) {
  return Object.values(WINDOWS).find(w => m >= w.from && m < w.to)?.key || null
}
const addDay = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
export const weekdayOf = date => new Date(`${date}T12:00:00Z`).getUTCDay() // 0 = Sunday
export const isWeekday = date => weekdayOf(date) % 6 !== 0
// P1274 — the coming days to book on, one rule for every picker: `n` dates (YYYY-MM-DD) from `from` on that `keep` says
// yes to, looking `span` days ahead at most.
export function comingDays(from, n, keep = isWeekday, span = 60) {
  const out = []
  for (let i = 0; i < span && out.length < n; i++) { const d = addDay(from, i); if (keep(d)) out.push(d) }
  return out
}

// The next open slot: { iso, clock, date, va, window, inWindow } or null.
//   from      the earliest instant (now, or the time a call must come after)
//   window    a window key (see preferredWindow); exact = a clock time ('3:00 PM') on `date` to try first
//   clientTz  the client's zone (no zone: null; the booker picks one first, never a guess)
//   team, calls, load, prefer, exceptId: as vaSlots
//   days      how many calendar days to look ahead (weekends and days nobody is on shift are skipped by the rule)
//   before    an instant the call must start before (a cancellation before the old policy's next draft), optional
// An exact time that's taken books the next open slot after it in the same window. Nothing open in the window within
// `days` → the first open slot at any time in the team's hours (inWindow false), so a call is never left unbooked.
export function nextSlot({ from, window = DEFAULT_WINDOW, exact = null, date = null, clientTz, team, calls = [], load, prefer = null, exceptId = null, days = 14, step = 30, before = null }) {
  if (!clientTz || !from) return null
  const win = WINDOWS[windowKey(window) || DEFAULT_WINDOW]
  const start = date || dateOf(from, clientTz)
  const fits = s => s.open && s.iso >= from && (!before || s.iso < before)
  const scan = (fromMin, toMin, firstDate) => {
    for (let i = 0; i < days; i++) {
      const d = addDay(firstDate, i)
      const clocks = clocksBetween(i === 0 && exact ? Math.max(fromMin, clockMin(exact) ?? fromMin) : fromMin, toMin - step, step)
      const hit = vaSlots({ date: d, clocks, clientTz, team, calls, prefer, exceptId, load }).find(fits)
      if (hit) return { ...hit, date: d }
    }
    return null
  }
  const exactWin = exact != null ? windowOfMinute(clockMin(exact)) : null
  const w = exact != null && exactWin ? WINDOWS[exactWin] : win
  const inWin = scan(w.from, w.to, start)
  if (inWin) return { iso: inWin.iso, clock: inWin.clock, date: inWin.date, va: inWin.va, window: w.key, inWindow: true }
  const any = scan(0, 24 * 60, start)
  return any ? { iso: any.iso, clock: any.clock, date: any.date, va: any.va, window: windowOfMinute(clockMin(any.clock)), inWindow: false } : null
}

// ── The agent rule ────────────────────────────────────────────────────────────────────────────────────────────
// Open when no appointment of this agent (appts: [{ id, iso }]) starts within length + buffer minutes of `iso`.
export const AGENT_GAP_MIN = 30
export const agentGap = (length, buffer) => Math.max(AGENT_GAP_MIN, (length || DEFAULT_APPT_MIN) + (buffer || 0))
export const agentFree = (iso, appts, { length = DEFAULT_APPT_MIN, buffer = 0, exceptId = null } = {}) =>
  !appts.some(a => a.id !== exceptId && a.iso && startsTooClose(a.iso, iso, agentGap(length, buffer)))
// Inside someone's working hours on their own clock: it starts at or after open and ends by close, on a workday.
// hours = { tz, open, close (minutes after midnight), days? (weekday numbers, 0 = Sunday) }.
export function inHours(iso, hours, length = DEFAULT_APPT_MIN) {
  const m = minuteOf(iso, hours.tz)
  const wd = new Date(`${dateOf(iso, hours.tz)}T12:00:00Z`).getUTCDay()
  return m >= hours.open && m + length <= hours.close && (!hours.days || hours.days.includes(wd))
}
// The slot list for an agent's appointment on the client's `date`. Outside the agent's hours = 'off' (not listed by
// the picker); within length + buffer of another appointment = 'taken'.
//   P1274, a real agent: week + agentTz = their own hours (agentOpen, below), blocked = the days they blocked
//   (YYYY-MM-DD on their clock), from = the earliest instant that can still be booked.
export function agentSlots({ date, clocks, clientTz, appts = [], length, buffer, exceptId = null, hours = null, week = null, agentTz = null, blocked = [], from = null }) {
  if (!clientTz) return []
  return clocks.map(clock => {
    const iso = instantOf(date, clock, clientTz)
    if (hours && !inHours(iso, hours, length || DEFAULT_APPT_MIN)) return { clock, iso, open: false, why: 'off' }
    if ((from && iso < from) || (week && !agentOpen(iso, { week, agentTz: agentTz || clientTz, personTz: clientTz, length })) || blocked.includes(dateOf(iso, agentTz || clientTz))) return { clock, iso, open: false, why: 'off' }
    const open = agentFree(iso, appts, { length, buffer, exceptId })
    return { clock, iso, open, why: open ? null : 'taken' }
  })
}

// ── The agent's follow-up call (P910) ────────────────────────────────────────────────────────────────────────
// A follow-up is the agent's own call, on the agent's calendar. Picked day and time: that slot. Otherwise the system
// books the most likely good time: the lead's best window on the lead's clock (else afternoon), inside the agent's
// working hours (week = Settings › Hours, { Mon: { on, start, end } } on the agent's zone), and never within 30
// minutes of another booked call: 30 minutes clear before and after (start to start at least length + 30).
export const FOLLOW_CLEAR_MIN = 30
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
// Inside the agent's week on their clock: a working day, starting at or after its start, ending by its end.
export function inWeek(iso, week, tz, length = DEFAULT_APPT_MIN) {
  if (!week) return true
  const day = week[WD[new Date(`${dateOf(iso, tz)}T12:00:00Z`).getUTCDay()]]
  if (!day?.on) return false
  const m = minuteOf(iso, tz)
  return m >= clockMin(day.start) && m + length <= (clockMin(day.end) || 24 * 60) // an end at midnight is the day's end
}
// P1274 — is the agent open then? With working hours saved: inside them. With none saved: any time from 8 AM to 8 PM on
// the person's clock, any day. The server keeps the same rule (migration 402 agent_open_for).
export const NO_HOURS_MIN = { from: 8 * 60, to: 20 * 60 }
export const noHours = week => !!week && !WD.some(d => week[d]?.on)
export function agentOpen(iso, { week = null, agentTz, personTz = null, length = DEFAULT_APPT_MIN }) {
  if (!noHours(week)) return inWeek(iso, week, agentTz, length)
  const m = minuteOf(iso, personTz || agentTz)
  return m >= NO_HOURS_MIN.from && m + length <= NO_HOURS_MIN.to
}
// The follow-up's slot: { iso, clock, date, window, inWindow } or null.
//   from      the earliest instant (now)
//   window    the lead's best time ('Evenings', 'morning', …); none → afternoon
//   date      a day the agent picked (YYYY-MM-DD on the lead's clock), optional; exact = a clock time on it, optional
//   leadTz    the lead's zone (falls back to the agent's); agentTz, week: the agent's zone and hours
//   personTz  the lead's own zone when leadTz is the clock a time was picked on (no hours saved reads it)
//   appts     the agent's booked calls [{ id, iso }]; exceptId = the follow-up being moved
//   also      one more rule a time must pass, optional (P1281: a weekday, inside the old carrier's hours)
export function followUpSlot({ from, window = null, date = null, exact = null, leadTz = null, personTz = null, agentTz, week = null, appts = [], exceptId = null, days = 14, step = 30, length = DEFAULT_APPT_MIN, also = null }) {
  const tz = leadTz || agentTz
  if (!tz || !from) return null
  const ok = iso => iso > from && (!also || also(iso)) && agentOpen(iso, { week, agentTz: agentTz || tz, personTz: personTz || tz, length }) && agentFree(iso, appts, { length, buffer: FOLLOW_CLEAR_MIN, exceptId })
  if (date && exact) {
    const iso = instantOf(date, exact, tz)
    return iso ? { iso, clock: exact, date, window: windowOfMinute(clockMin(exact)), inWindow: true, picked: true, free: ok(iso), off: iso < from || !agentOpen(iso, { week, agentTz: agentTz || tz, personTz: personTz || tz, length }) } : null
  }
  const soon = new Date(Date.parse(from) + 5 * 60000).toISOString() // our own pick is never a time that passes while they save
  const win = WINDOWS[windowKey(window) || DEFAULT_WINDOW]
  const first = date || dateOf(from, tz)
  const scan = (fromMin, toMin, n) => {
    for (let i = 0; i < n; i++) {
      const d = addDay(first, i)
      if (n > 1 && noHours(week) && !isWeekday(d)) continue // no hours saved: we don't pick a weekend for them
      for (const clock of clocksBetween(fromMin, toMin - step, step)) {
        const iso = instantOf(d, clock, tz)
        if (iso && iso >= soon && ok(iso)) return { iso, clock, date: d }
      }
    }
    return null
  }
  // The picked day first (its window, then any open time that day), then the days after it.
  const hit = scan(win.from, win.to, date ? 1 : days) || (date && scan(0, 24 * 60, 1)) || (date && scan(win.from, win.to, days)) || scan(0, 24 * 60, days)
  if (!hit) return null
  const inWindow = windowOfMinute(clockMin(hit.clock)) === win.key
  return { ...hit, window: windowOfMinute(clockMin(hit.clock)), inWindow }
}

// A slot list as Select options: taken ones greyed out and not pickable.
export const slotOptions = (slots, { mine = null } = {}) => slots.map(s => ({
  value: s.clock, label: s.clock, disabled: !s.open,
  sub: s.why === 'taken' ? 'Taken' : s.why === 'off' ? 'Nobody on shift' : s.va && mine && s.va.id !== mine ? `Goes to ${s.va.name.split(' ')[0]}` : undefined,
}))
