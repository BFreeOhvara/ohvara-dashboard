// P1242 — "Questions to ask" on a recruiting call. Pure: the starting list (Quincy's six, Dec 23, tidied), and what a
// question may not ask. Answers are kept on the applicant with the question's own words, so editing the list never
// loses an old answer. Leaders only.
export const START_QUESTIONS = [
  { id: 'own', q: 'Have you worked for yourself or been paid on a 1099 before? What did that mean to you?' },
  { id: 'why', q: 'Why life insurance, and why sales? What do you know about it so far?' },
  { id: 'year', q: 'Where do you want to be a year from now, and what do you expect from this?' },
  { id: 'hours', q: 'What hours could you give this each week?' },
  { id: 'work', q: 'Do you have another job or other work commitments right now?' },
  { id: 'lead', q: 'Tell me about a time you led people or got through something hard at work. What makes you a good fit?' },
]
export const MAX_QUESTIONS = 12
export const Q_MAX = 200
export const A_MAX = 500

const NEVER = /\b(how old|your age|their age|age|birth ?day|date of birth|born|pregnan\w*|kids?|child(ren)?|married|marital|spouse|husband|wife|boyfriend|girlfriend|family|families|parents?|religio\w*|church|pray\w*|faith|citizen\w*|immigra\w*|green card|visa status|nationality|health|healthy|medical|medication|disab\w*|illness\w*|sick)\b/i
const SET_HOURS = /\b\d+\s*(\+|plus|or more)?\s*(hours|hrs)\b|\b\d{1,2}(:\d{2})?\s*(am|pm)\b/i
// '' = fine to ask.
export function questionProblem(q) {
  const t = String(q || '').trim()
  if (t.length < 5) return 'Write the question.'
  if (NEVER.test(t)) return 'Leave out age, health, family, religion and immigration.'
  if (SET_HOURS.test(t)) return 'Ask what hours they could give, not for set hours.'
  return ''
}
export const answeredCount = (list, answers) => (list || []).filter(x => String(answers?.[x.id]?.a || '').trim()).length
// Answers to questions no longer on the list still show, under the words they were asked with.
export const oldAnswers = (list, answers) => Object.entries(answers || {}).filter(([id, v]) => String(v?.a || '').trim() && !(list || []).some(x => x.id === id)).map(([id, v]) => ({ id, q: v.q, a: v.a }))
