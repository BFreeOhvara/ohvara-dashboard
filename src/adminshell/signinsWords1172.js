// P1172 — Admin › Agents sign-ins: the words and the flag rule (pure, for node --test).
export const SHARING_AT = 3 // forced sign-outs in 7 days that raise the flag

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
// null when nothing is known (no sign-in this week, or the migration isn't applied).
export function signinLine(st) {
  if (!st) return null
  const devices = Number(st.devices) || 0, forced = Number(st.forced) || 0
  if (!devices && !forced) return null
  return { text: `Sign-ins: ${plural(devices, 'device')} this week · ${plural(forced, 'forced sign-out')}`, flag: forced >= SHARING_AT, forced, devices }
}

// The sample counts, by position, so the preview shows a calm line and a flagged one.
const SAMPLE = [{ devices: 4, forced: 5 }, { devices: 2, forced: 0 }, { devices: 1, forced: 0 }, { devices: 3, forced: 1 }]
export const sampleSignins = ids => Object.fromEntries(ids.slice(0, SAMPLE.length).map((id, i) => [id, SAMPLE[i]]))
