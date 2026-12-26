// P1273 — why a save didn't happen, in words for the screen: the database's own when it said no, plain ones when it
// never answered.
const NO_NET = /fetch|network|load failed|timed? ?out|aborted/i
export function whyNot(error) {
  if (!error) return ''
  if (error.code === '57014') return 'It took too long. Try again.'
  if (NO_NET.test(error.message || '')) return 'Check your internet and try again.'
  if (/row-level security/i.test(error.message || '')) return 'You can’t do that on this client.'
  return error.message ? `${error.message.trim().replace(/[.!?]$/, '')}.` : 'Try again.'
}

// "Ann Lee", "Ann Lee and Bo Ray", "Ann Lee, Bo Ray and 3 more".
export function nameList(names = []) {
  if (names.length <= 2) return names.join(' and ')
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`
}
