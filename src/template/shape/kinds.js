// P1299 — what's on the calendar, a color each, the same in the week, the month and a phone's day: filled, with dark words (cal.css). Something that's over
// is the same color, faded; a no show is gray.
export const KINDS = { appt: ['blue', 'Appointments'], follow: ['yellow', 'Follow-ups'], recruit: ['purple', 'Recruiting'], training: ['green', 'Trainings'], old: ['orange', 'Old policies'], missed: ['gray', 'No shows'] }
export const kindOf = e => (e.kind === 'training' || e.kind === 'recruit' ? e.kind : e.old ? 'old' : /follow/i.test(e.label || '') ? 'follow' : 'appt')
export const hueOf = k => KINDS[k]?.[0] || 'gray'
