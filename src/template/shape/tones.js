// P1302 — a status is a word on its soft color (skin.css): red = needs you or something went wrong, yellow = waiting on you soon, green = sold, paid or in
// force, blue = booked or moving, gray = nothing to do. The names the older pages still use for other colors come out as one of these five.
const COLORS = ['red', 'yellow', 'blue', 'green', 'gray'], WAS = { orange: 'yellow', purple: 'gray' }
export const STATUS = { ringing: 'green', hot: 'red', live: 'blue', asked: 'red', due: 'yellow', later: 'blue', result: 'yellow', booked: 'blue', follow: 'gray', sold: 'green', no_show: 'gray', not_interested: 'gray', closed: 'gray', team: 'gray', needs: 'red', waiting: 'gray', force: 'green', off: 'gray' }
// Today's own words for a color, for the lines that still say it that way.
const OLD = { warn: 'yellow', blue: 'blue', teal: 'gray', green: 'green', mute: 'gray', rose: 'red', violet: 'gray' }
export const colorOf = t => (COLORS.includes(t) ? t : WAS[t] || STATUS[t] || OLD[t] || 'gray')
// How far somebody is: four parts, each with the steps of the tracker that are in it.
export const WAY = [
  ['study', 'Studying', 'gray', ['applied', 'call', 'studying']],
  ['test', 'Test and fingerprints', 'blue', ['exam', 'passed', 'npn']],
  ['contract', 'Contracting', 'gray', ['contracting', 'academy', 'signoff']],
  ['sell', 'Selling', 'green', ['selling']],
]
export const wayOf = p => (p.leader ? 3 : Math.max(0, WAY.findIndex(w => w[3].includes(p.step))))
