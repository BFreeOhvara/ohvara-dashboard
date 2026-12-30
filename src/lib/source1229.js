// P1229 — the page an answer of Athena's rests on, in words. No React here, so node --test runs it.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// "Dec 15", and with the year when it isn't this one.
export const dayWords = (d, now = new Date()) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(d || '')); return m ? `${MON[m[2] - 1]} ${Number(m[3])}${Number(m[1]) === now.getFullYear() ? '' : `, ${m[1]}`}` : '' }
// The page's own date when it has one, else the day it was read. An old one says so.
export function sourceWhen(f, now = new Date()) {
  if (f.leader) return `your leader, ${dayWords(f.leader, now)}`
  const w = f.date ? `updated ${dayWords(f.date, now)}` : f.read ? `read ${dayWords(f.read, now)}` : ''
  return f.old ? `${w}${w ? ', ' : ''}may be out of date` : w
}
