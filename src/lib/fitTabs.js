// P1230 — which tabs fully fit a phone's tab bar, and which go behind "More". Pure numbers, no DOM.
//   widths: every tab at its natural width   more: the More button reading "More"   extra: what its arrow adds to a tab's name
//   avail: the room inside the bar           active: the open tab's place (-1 = none)
// Returns how many tabs show, first ones first. All of them = no More button. Never squeezes: a tab that doesn't fully
// fit isn't shown. When the open tab is behind More the button carries its name, so that name's width counts.
export function fitCount({ widths = [], gap = 0, avail = 0, more = 0, extra = 0, active = -1 }) {
  const n = widths.length
  const sum = k => widths.slice(0, k).reduce((t, w) => t + w, 0) + gap * Math.max(0, k - 1)
  if (sum(n) <= avail) return n
  for (let k = n - 1; k > 0; k--) {
    const btn = active >= k ? widths[active] + extra : more
    if (sum(k) + gap + btn <= avail) return k
  }
  return 0
}
