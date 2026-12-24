// P1241 — what never goes where it shouldn't: Social Security, license and bank numbers (never in Ohvara), and health answers
// (the call sheet only, never Athena's log). No imports: npm run sync:athena copies this file to the athena function.
// ── Numbers that never belong here ──────────────────────────────────────────────────────────────────────────────────────
// 'ssn' | 'bank' | 'license' | null. Same patterns, same order, as call_sheet_private().
export function privateNumber(text) {
  const t = String(text || '').toLowerCase().replace(/[\u2010-\u2014]/g, '-').replace(/\u00a0/g, ' ')
  if (!/[0-9]/.test(t)) return null
  if (/(^|[^0-9])[0-9]{3}[-. ]+[0-9]{2}[-. ]+[0-9]{4}([^0-9]|$)/.test(t)) return 'ssn'
  if (/(ssn|social *(security)? *(number|num|no|#))[^0-9$]{0,20}[0-9][0-9. -]{2,}/.test(t)) return 'ssn'
  if (/social[^0-9$]{0,25}[0-9]([. -]?[0-9]){5,}/.test(t)) return 'ssn'
  if (/(routing|aba|account|acct)[^0-9$]{0,20}[0-9]([ -]?[0-9]){5,}/.test(t)) return 'bank'
  const s = t.replace(/([+]?1[-. ]?)?[(]?[0-9]{3}[)]?[-. ]+[0-9]{3}[-. ]+[0-9]{4}/g, ' ')          // phone numbers are fine
  if (/(bank|checking|savings)[^0-9$]{0,20}[0-9]([ -]?[0-9]){7,}/.test(s)) return 'bank'
  if (/(^|[^0-9])[0-9]{4}[ -]+[0-9]{4}[ -]+[0-9]{4}[ -]+[0-9]{1,4}([^0-9]|$)/.test(s)) return 'bank'
  if (/[0-9]{12,}/.test(s)) return 'bank'
  if (/(driver|licen[sc]e|(^|[^a-z])dl([^a-z]|$))[^0-9]{0,24}[0-9]([ -]?[0-9]){4,}/.test(s)) return 'license'
  if (/(^|[^a-z0-9])[a-z][0-9]{3}-[0-9]{3}-[0-9]{2}-[0-9]{3}-[0-9]/.test(s)) return 'license'
  if (/(^|[^a-z0-9])[a-z]{1,2}[0-9]{7,14}([^0-9]|$)/.test(s)) return 'license'
  if (/(^|[^0-9])[0-9]{3}[-. ]+[0-9]{3}[-. ]+[0-9]{3}([^0-9]|$)/.test(s)) return 'ssn'
  if (/(^|[^0-9])[0-9]{9}([^0-9]|$)/.test(s)) return 'ssn'
  if (/(^|[^0-9])[02-9][0-9]{10}([^0-9]|$)/.test(s)) return 'bank'
  return null
}
const WHAT = { ssn: 'a Social Security number', license: 'a driver’s license number', bank: 'a bank or card number' }
export const refusedWords = why => (WHAT[why] ? `Not saved. That looks like ${WHAT[why]}. Ask for it inside the carrier’s app.` : 'Not saved. Check this one.')

// ── Athena never keeps health answers ───────────────────────────────────────────────────────────────────────────────────────
const HEALTH = /\b(diabet\w*|insulin|a1c|metformin|cancer|tumou?r|chemo\w*|stroke|heart (attack|failure|disease|surgery|condition|problems?)|stents?|bypass|pacemaker|copd|emphysema|asthma|oxygen|dialysis|kidney|liver|hepatitis|cirrhosis|hiv|aids|dementia|alzheimer\w*|parkinson\w*|seizures?|epilep\w*|depress\w*|anxiety|bipolar|schizo\w*|blood pressure|hypertensi\w*|cholesterol|neuropathy|lupus|arthritis|sleep apnea|medicines?|medications?|prescri\w*|diagnos\w*|surgery|smok(es|er|ed|ing)|tobacco|vap(es|ing)|height|weigh(s|t)?|pounds|lbs|oxycodone|lisinopril|\d+ ?mg)\b/i
export const soundsLikeHealth = text => HEALTH.test(String(text || ''))
export const HEALTH_TO_SHEET = 'I don’t keep health answers. Type those on the call sheet. Only you can open them there.'
// What Athena must not keep: a private number any time; health while a call sheet is what they're on about.
export function notForAthena(text, page) {
  const why = privateNumber(text)
  if (why) return `I can’t keep ${WHAT[why]}. Ask for it inside the carrier’s app.`
  return page?.sheets && (page.sheet || /\bsheet\b/i.test(text)) && soundsLikeHealth(text) ? HEALTH_TO_SHEET : null
}
