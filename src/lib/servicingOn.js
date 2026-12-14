// P1179 (Brayden, Dec 14): ONE answer to "does this agent have Servicing?", the one Billing gives. On = the product is
// on (in what they picked and pay for), or an admin turned it on for a free account (Admin › Agents › Servicing, on a
// comped account). Unknown reads as off, and being a comped or test account is not Servicing by itself.
// Screens read it as useProducts().serve: hooks/agentRealData.js puts the turned-on case into the picks.
import { has, norm } from './products.js'

export const servicingTurnedOn = profile => profile?.billing_exempt === true && profile.has_servicing === true
export const withServicing = (picked, profile) => norm(servicingTurnedOn(profile) ? [...(picked || []), 'servicing'] : picked)
export const hasServicingOf = (profile, picked) => has(withServicing(picked, profile), 'servicing')
