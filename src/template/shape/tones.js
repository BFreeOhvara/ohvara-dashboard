// P1296 — one color, one meaning, on every page (skin.css has the colors themselves): red = needs you now or hot, blue = booked or expected,
// yellow = follow up or waiting, green = sold, paid or good, orange = off track, not interested or an old policy, gray = no show or done,
// purple = recruiting. The word is always there too. A line says where somebody stands with the circle; it isn't "their" color.
const COLORS = ['red', 'blue', 'yellow', 'green', 'orange', 'gray', 'purple']
export const STATUS = { ringing: 'green', hot: 'red', live: 'blue', asked: 'red', due: 'blue', later: 'blue', result: 'blue', booked: 'blue', follow: 'yellow', sold: 'green', no_show: 'gray', not_interested: 'orange', closed: 'gray', team: 'gray', needs: 'red', waiting: 'yellow', force: 'green', off: 'orange' }
// The shell's own words for a color, for the lines that still say it that way.
const OLD = { warn: 'orange', blue: 'blue', teal: 'yellow', green: 'green', mute: 'gray', rose: 'red', violet: 'purple' }
export const colorOf = t => (COLORS.includes(t) ? t : STATUS[t] || OLD[t] || 'gray')
