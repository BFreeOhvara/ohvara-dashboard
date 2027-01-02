import { podium } from '../../lib/team1120.js'

// P1302 — who stands on the podium (only people who sold, three at most: second, first, third) and everybody under it, in the same order.
export const split = rows => { const sold = rows.filter(a => Number(a.ap) > 0), { stand } = podium(sold); return { stand, rest: rows.filter(a => !stand.includes(a)) } }
