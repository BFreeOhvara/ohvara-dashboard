import { useSyncExternalStore } from 'react'
import { useTeamTab } from '../useTeamPage'
import { carriersOf } from './agency.js'

// Whose agency this is about: people on our own team, and their leaders. Anybody else has none of it, so none of it shows.
export const useInAgency = () => useTeamTab().kind === 'house'
// What they signed while clicking through. Forgotten on a reload.
let signed = []
const subs = new Set(), sub = f => { subs.add(f); return () => subs.delete(f) }, get = () => signed
export const sign = name => { signed = [...signed, name]; subs.forEach(f => f()) }
export const useCarriers = () => carriersOf(useSyncExternalStore(sub, get, get))
