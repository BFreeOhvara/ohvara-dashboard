import { supabase } from '../../lib/supabase'
import { isNativeApp } from '../../lib/native'
import { isMobileDevice } from '../../lib/platform'
import { arrivalFor, forgetArrival } from '../../lib/appArrival'

// P1140 — the device this page runs on, for the arrival rules (lib/appArrival.js).
export const arrivalWhere = () => (isNativeApp() ? 'app' : isMobileDevice() ? 'phone' : 'desktop')

const sessionStore = () => { try { return window.sessionStorage } catch { return null } }

// One decision per person per page load, read by the Get the app pop-up (ArrivalGetApp) and the onboarding video
// (IntroProvider).
export const arrivalOf = userId => arrivalFor({ supabase, userId, where: arrivalWhere(), storage: sessionStore() })

// P1221: every phone-browser sign-in is a new visit, so signing out forgets this tab's mark.
try { supabase.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') forgetArrival(sessionStore()) }) } catch { /* no client */ }
