// P1238 — a Team Leader's idea, as the leader sees it. No imports: runs under node --test.
// An idea goes on the list for the next morning's prompts. No person at Ohvara is ever named to a leader, and an idea is never
// graded in front of them. What is kept for the build (her private worry, what it touches) never reaches this side.
export const STEPS = ['Got it', 'Being built', 'Live']
export const LEADER = { new: 'Got it', question: 'One question for you', queued: 'Being built', live: 'Live', not_now: 'Not now' }
export const stepOf = status => STEPS.indexOf(LEADER[status])
export const wantWords = n => (n > 1 ? `${n} of you want this` : '')
export const ON_THE_LIST = 'Got it. It’s on the list, and I’ll tell you when it’s live.'
// The bell in the pictures (real ones come from the server, with their own types).
export const IDEA_NOTES = [
  ['idea_news', 'Your idea is live', 'Sort the Agents page by exam date', '/agent/team', 0.02],
  ['idea_question', 'One thing before we build it', 'Once a mock call is booked, can they move it?', '/agent?athena=1', 1.3],
]
