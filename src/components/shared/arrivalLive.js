import { supabase } from '../../lib/supabase'
import { isNativeApp } from '../../lib/native'
import { isMobileDevice } from '../../lib/platform'
import { arrivalFor } from '../../lib/appArrival'

// P1140 — the device this page runs on, for the arrival rules (lib/appArrival.js).
export const arrivalWhere = () => (isNativeApp() ? 'app' : isMobileDevice() ? 'phone' : 'desktop')

const sessionStore = () => { try { return window.sessionStorage } catch { return null } }

// One decision per person per page load, read by the Get the app sheet (ArrivalGetApp) and the onboarding video
// (IntroProvider).
export const arrivalOf = userId => arrivalFor({ supabase, userId, where: arrivalWhere(), storage: sessionStore() })
