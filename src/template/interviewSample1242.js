// P1242 — the sample team's interview questions and one applicant's answers, in memory only.
import { START_QUESTIONS } from '../lib/interview1242.js'

let s = { list: START_QUESTIONS, answers: { sr4: { own: { q: START_QUESTIONS[0].q, a: 'Ran his own lawn business for 3 years. Likes that the work is his.' }, why: { q: START_QUESTIONS[1].q, a: 'A friend sells final expense. Knows the basics.' } } } }
const subs = new Set()
const put = n => { s = n; subs.forEach(f => f()) }
export const interviewSub = f => { subs.add(f); return () => subs.delete(f) }
export const interviewSnap = () => s
export const SAMPLE_INTERVIEW = {
  async answer(app, x, a) { await new Promise(r => setTimeout(r, 200)); put({ ...s, answers: { ...s.answers, [app]: { ...s.answers[app], [x.id]: { q: x.q, a } } } }) },
  async list(list) { await new Promise(r => setTimeout(r, 200)); put({ ...s, list }) },
}
