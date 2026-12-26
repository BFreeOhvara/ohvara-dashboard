// P1024 (Brayden, Nov 16): people are shown by name, never by email. One place decides what a usable name is.
// A name is missing when it is blank, still the email the account was made with (older sign-ups saved it that
// way), or the "New user" stand-in. Missing names show as "New user" until the person's name is set.
export const NO_NAME = 'New user'
// Someone who deleted their account (account_delete writes it). They stay a member so a team's totals don't move, and are nobody to look after.
export const GONE = 'Deleted user'
export const isGone = p => p?.name === GONE

export const hasRealName = n => {
  const s = typeof n === 'string' ? n.trim() : ''
  return !!s && !s.includes('@') && s !== NO_NAME
}

// The first candidate that is a real name, else "New user". Never returns an email.
export const personName = (...names) => names.find(hasRealName)?.trim() || NO_NAME

// "Sam Ellis" → ['Sam', 'Ellis']; "Ana" → ['Ana', '']; a missing name → ['', ''].
export const splitName = n => {
  if (!hasRealName(n)) return ['', '']
  const [first, ...rest] = n.trim().split(/\s+/)
  return [first, rest.join(' ')]
}

export const joinName = (first, last) => `${String(first || '').trim()} ${String(last || '').trim()}`.trim()

// P1162 (Brayden, Dec 12): names are capitalized when saved. A word typed all lowercase or ALL CAPS gets a capital at
// the start and after a hyphen or apostrophe ("mary-jane o'brien" → "Mary-Jane O'Brien", "JOHN" → "John"); a word in
// mixed case is kept exactly ("McDonald", "DeShawn"); a Roman-numeral suffix stays ("III"), and so do initials ("AJ"). Same rule as the database
// (public.name_case, migration 323), which applies it to every save.
const ROMAN = /^(II|III|IV|V|VI|VII|VIII|IX|X)$/
const capWord = w => w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
const NAMEY = /^[\p{L}'’.-]+$/u
export const nameCase = s => {
  const t = String(s ?? '').trim()
  if (!t || t.includes('@') || t === NO_NAME || t === GONE) return t
  return t.split(/\s+/).map((w, i) =>
    (i > 0 && ROMAN.test(w)) || !NAMEY.test(w) || (w.length <= 2 && w === w.toUpperCase() && w !== w.toLowerCase()) ? w : (w === w.toLowerCase() || w === w.toUpperCase()) ? capWord(w) : w).join(' ')
}
export const joinNameCased = (first, last) => joinName(nameCase(first), nameCase(last))
