import { SAMPLE_SPONSORS, sampleAgency } from '../agencySample'

// P1293 — with Servicing off, a team doesn't pay for it and nobody on the team has it. The made-up team is worked out from these two lists,
// so they're changed before anybody reads them. Nothing here is saved anywhere.
export function noServicing() {
  const i = SAMPLE_SPONSORS.findIndex(s => s.product === 'servicing')
  if (i >= 0) SAMPLE_SPONSORS.splice(i, 1)
  sampleAgency().roster.forEach(r => { r.has.servicing = false })
}
