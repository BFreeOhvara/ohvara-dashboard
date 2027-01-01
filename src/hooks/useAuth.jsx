import { useState, useEffect, useRef, useContext } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AuthContext } from './authContext'
import { supabase } from '../lib/supabase'
import { stopPush } from '../lib/push'
import { isNativeApp } from '../lib/native'
import { SERVER_DOWN } from '../lib/serverDown'
import { switchAccount } from '../lib/accountScope.js'
import { fetchBotCheck } from '../lib/signupStatus'
import { forgetHere, markHere } from '../lib/licensed1278'
import {
  SESSION_LIMITS, LIMIT_KEYS, ACTIVITY_EVENTS, limitsApply, limitBroken, mustWait, ensureStamps, markLogin,
  noteActivity, clearStamps, safeReturnPath,
} from '../lib/sessionLimits'
import {
  OUT_KEYS, HEARTBEAT_MS, deviceKind, deviceLabel, devicePlace, isRecruitToken, sessionIdOf, onSignedOutElsewhere,
} from '../lib/deviceGuard'

// P970 — the stamps live in localStorage (shared by every tab); blocked storage means no limits, never a lockout.
function stampStore() { try { return window.localStorage } catch { return null } }


export function AuthProvider({ children }) {
  const [session,        setSession]        = useState(undefined)
  const [profile,        setProfile]        = useState(null)
  const [profileLoading, setProfileLoading] = useState(false)
  // Prompt 720 — two-step verification. `aal` is the session's assurance
  // level ({ current, next }); undefined until the first read for a session,
  // so `loading` holds and no page flashes before the code step.
  const [aal,            setAal]            = useState(undefined)
  // Tracks which user the loaded profile belongs to, so token refreshes
  // and focus-replayed SIGNED_IN events never re-trigger the loading
  // spinner (which unmounts the whole dashboard — open modals included).
  const profileUserId = useRef(null)
  // P970 — the user whose 8 h / 7 day limits were checked on load. `loading` holds until then, so an agent past a
  // limit goes to the login page without the portal flashing first.
  const [limitsUid, setLimitsUid] = useState(null)
  const expiring = useRef(false)
  // P1172: this device's auth session id, a deliberate sign-out in progress, and "already showing the signed-out screen".
  const mySession = useRef(null)
  const leaving = useRef(false)
  const outShown = useRef(false)
  const latest = useRef({ session: null, profile: null })
  latest.current = { session, profile }
  // P1173: the user each profile read was for, so a slow read for the previous account can never land.
  const profileAsk = useRef(0)
  const renewed = useRef(null) // P1278: the user whose sign-in was made new once (below)
  const qc = useQueryClient()
  // P1173: a different user (or none) clears every cache before anything renders for them (lib/accountScope.js).
  const scopeTo = s => switchAccount(s?.user?.id || null, { qc, db: supabase })

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      scopeTo(session)
      setSession(session)
      readAal(session)
      if (session) fetchProfile(session.user.id, false, session.access_token)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      scopeTo(session)
      setSession(session)
      // P1172: a sign-out we didn't ask for (the refresh token was revoked) asks the server why, with the old id.
      const was = mySession.current
      mySession.current = session ? sessionIdOf(session.access_token) : null
      if (!session && was && !leaving.current) setTimeout(() => askWhyOut(was), 0)
      if (session) leaving.current = false
      if (!session) {
        profileUserId.current = null
        profileAsk.current += 1
        setProfile(null)
        setProfileLoading(false)
        setAal(null)
        return
      }
      // Re-read the assurance level on a new sign-in, a verified code and
      // every refresh (enrolling or removing a factor refreshes the session).
      // Deferred: supabase-js warns against awaiting auth calls inside this
      // callback, since it holds the auth lock while it runs.
      // A different user starts unread (holds `loading`); a replayed SIGNED_IN
      // for the same user must not, or the dashboard would unmount on focus.
      if (profileUserId.current !== session.user.id) setAal(undefined)
      if (['SIGNED_IN', 'MFA_CHALLENGE_VERIFIED', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event) || profileUserId.current !== session.user.id) {
        setTimeout(() => readAal(session), 0)
      }
      // Supabase fires TOKEN_REFRESHED (and replays SIGNED_IN) when the
      // tab regains visibility. Same user + profile already loaded →
      // update the session silently and touch nothing else.
      // P1300: unless they went from recruit to agent, or back. It's the same user with another kind of sign-in, so who they are is read again.
      const turned = !!latest.current.profile && isRecruitToken(session.access_token) !== (latest.current.profile.role === 'recruit')
      if (profileUserId.current === session.user.id && !turned) return
      // P1173: the previous account's profile (name, role) goes at once; the loader holds until this one's is read.
      if (profileUserId.current) { profileUserId.current = null; setProfile(null) }
      fetchProfile(session.user.id, event === 'SIGNED_IN', session.access_token)
    })

    // Page visibility: supabase-js pauses token auto-refresh while the
    // tab is hidden and resumes on return. Resuming explicitly here makes
    // the refresh happen in the background the moment the rep tabs back,
    // instead of stalling the first query they trigger.
    function onVisibility() {
      if (document.visibilityState === 'visible') {
        supabase.auth.startAutoRefresh()
      } else {
        supabase.auth.stopAutoRefresh()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    // P1172: any request refused by the server's guard (lib/supabase.js guardedFetch).
    const offOut = onSignedOutElsewhere(() => showSignedOut())

    return () => {
      offOut()
      subscription.unsubscribe()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount; the P1172 handlers read refs only
  }, [])

  // P970 — sign an agent out of the WEB portal after 8 h idle or 7 days since login. Admin, VAs and the phone app
  // never. Returns true when it signed them out (or is about to).
  function checkLimits() {
    const { session: ses, profile: prof } = latest.current
    const store = stampStore()
    if (!store || !ses?.user?.id || !prof) return false
    const native = isNativeApp()
    if (!limitsApply({ role: prof.role, native })) return false
    const now = Date.now()
    const { lastActive, loginAt } = ensureStamps(store, ses.user.id, now)
    const reason = limitBroken({ role: prof.role, native, now, lastActive, loginAt })
    if (!reason) return false
    if (mustWait({ reason, now, lastActive, doc: document })) return false
    expireSession(reason)
    return true
  }

  async function expireSession(reason) {
    if (expiring.current) return
    expiring.current = true
    const back = safeReturnPath(window.location.pathname + window.location.search + window.location.hash)
    try {
      sessionStorage.setItem(LIMIT_KEYS.note, reason)
      if (back) sessionStorage.setItem(LIMIT_KEYS.back, back)
    } catch { /* storage blocked */ }
    const store = stampStore()
    if (store) clearStamps(store)
    try { await signOut() } catch (err) { console.error('[useAuth] limit sign-out failed:', err) }
    // A full load drops every cached page of data along with the session.
    window.location.replace('/login')
  }

  // P1172 — this device was signed out because the account signed in on another device of the same kind.
  async function askWhyOut(sid) {
    try {
      const { data } = await supabase.rpc('device_out_reason', { p_session: sid })
      if (data?.replaced) showSignedOut()
    } catch { /* not applied yet / offline: the plain login page */ }
  }
  async function showSignedOut() {
    if (outShown.current) return
    outShown.current = true
    try {
      sessionStorage.setItem(OUT_KEYS.note, `replaced_${deviceKind(isNativeApp())}`)
      const email = latest.current.session?.user?.email
      if (email) sessionStorage.setItem(OUT_KEYS.email, email)
    } catch { /* storage blocked */ }
    const st = stampStore()
    if (st) clearStamps(st)
    leaving.current = true
    // The server already ended the session; this only clears it here.
    try { await supabase.auth.signOut({ scope: 'local' }) } catch { /* already gone */ }
    window.location.replace('/login')
  }

  // On load (once the profile is in) and whenever the user changes.
  const uid = session?.user?.id || null
  const role = profile?.role || null
  const signedOut = session === null
  useEffect(() => {
    if (!uid) {
      if (signedOut) { const st = stampStore(); if (st) clearStamps(st) }
      return
    }
    if (!profile) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the check reads the clock and storage, so it can only run here
    if (!checkLimits()) setLimitsUid(uid)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, role, signedOut])

  // A tab left open: activity stamps, a timer, and a look when the tab comes back.
  const watching = !!uid && limitsUid === uid && limitsApply({ role, native: isNativeApp() })
  useEffect(() => {
    if (!watching) return undefined
    const store = stampStore()
    let handled = 0
    function onActivity() {
      const now = Date.now()
      if (now - handled < 1000) return
      handled = now
      // Look first: the first touch after a long absence must not reset the clock.
      if (checkLimits()) return
      if (store) noteActivity(store, now)
    }
    const onBack = () => { if (document.visibilityState === 'visible') checkLimits() }
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, onActivity, { passive: true, capture: true })
    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('focus', onBack)
    const timer = setInterval(() => checkLimits(), SESSION_LIMITS.checkEveryMs)
    return () => {
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity, { capture: true })
      document.removeEventListener('visibilitychange', onBack)
      window.removeEventListener('focus', onBack)
      clearInterval(timer)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watching])

  // P1172 — register this device for its session, then a heartbeat while it's in view. A newer sign-in elsewhere
  // revokes it; the guard then refuses the next request and showSignedOut() runs. Admins are recorded, never limited.
  const sessionKey = session?.access_token ? sessionIdOf(session.access_token) : null
  const registered = !!uid && !!profile && role !== 'recruit' && limitsUid === uid && !!sessionKey
  useEffect(() => {
    if (!registered) return undefined
    const native = isNativeApp()
    const args = { p_kind: deviceKind(native), p_label: deviceLabel(navigator.userAgent, native), p_place: devicePlace() }
    let stopped = false
    async function beat() {
      if (stopped || document.visibilityState === 'hidden') return
      try {
        const { data } = await supabase.rpc('device_sign_in', args)
        if (data?.revoked) showSignedOut()
      } catch { /* not applied yet / offline: never a lockout */ }
    }
    beat()
    const t = setInterval(beat, HEARTBEAT_MS)
    const onBack = () => { if (document.visibilityState === 'visible') beat() }
    document.addEventListener('visibilitychange', onBack)
    return () => { stopped = true; clearInterval(t); document.removeEventListener('visibilitychange', onBack) }
  }, [registered, sessionKey])

  async function readAal(session) {
    if (!session) { setAal(null); return }
    try {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (error) throw error
      setAal({ current: data.currentLevel, next: data.nextLevel })
    } catch (err) {
      // Fail open to "no code needed": the portal still loads, and anything
      // a verified factor protects server-side would reject the request anyway.
      console.error('[useAuth] assurance level read failed:', err)
      setAal({ current: null, next: null })
    }
  }

  async function fetchProfile(userId, recordLogin = false, token = null) {
    // P1246: a recruit has no profile to read here; their portal brings its own info.
    if (isRecruitToken(token)) { profileAsk.current += 1; profileUserId.current = userId; setProfile({ id: userId, role: 'recruit', full_name: '', is_active: true }); setProfileLoading(false); return }
    // Only show the blocking loader on a genuine user change — silent
    // refetches must not flip `loading` (it swaps the app for a spinner).
    const isNewUser = profileUserId.current !== userId
    if (isNewUser) setProfileLoading(true)
    const ask = ++profileAsk.current
    // P1173: a newer read started (another user signed in, or signed out) — this answer is someone else's now.
    const stale = () => ask !== profileAsk.current
    try {
      // Own full row via a definer RPC — authenticated only has SELECT on
      // profiles' directory columns since migration 112. get_my_profile()
      // is keyed on auth.uid(), so userId is only used to track changes.
      const { data, error } = await supabase
        .rpc('get_my_profile')
        .maybeSingle()

      if (stale()) return
      if (data && data.id && data.id !== userId) {
        // The token in use belongs to someone else by now: never show their profile under this user.
        profileUserId.current = null
        setProfile(null)
      } else if (error) {
        // P1278: their account is a recruit's and this sign-in doesn't say so yet (made a moment too early). A new one does, and is read on its own.
        if (error.hint === 'sign_in_again' && renewed.current !== userId) {
          renewed.current = userId
          await supabase.auth.refreshSession()
          if (stale()) return
        }
        console.error('[useAuth] profiles query failed:', error.code, error.message)
        profileUserId.current = null
        setProfile(null)
      } else if (!data) {
        console.error('[useAuth] no profile row for user id:', userId)
        profileUserId.current = null
        setProfile(null)
      } else {
        profileUserId.current = userId
        setProfile(data)
        // Record last login time on actual SIGNED_IN events (fire and forget)
        if (recordLogin) {
          supabase
            .from('profiles')
            .update({ last_login_at: new Date().toISOString() })
            .eq('id', userId)
            .then(() => {})
        }
      }
    } catch (err) {
      if (stale()) return
      console.error('[useAuth] fetchProfile threw:', err)
      profileUserId.current = null
      setProfile(null)
    } finally {
      if (!stale()) setProfileLoading(false)
    }
  }

  async function signIn(identifier, password, captchaToken = '') {
    // Sign-in is by email (Prompt 720). An @ in the input means "use as-is".
    // Usernames survive only for the three legacy accounts that already have
    // one (testagent11, brayden11, testfulfill11); no screen mentions them.
    // Prompt 768 — a bare username signs in on the server (username-sign-in):
    // it looks the email up and checks the password there, and only a
    // session comes back. The browser never learns the email, so a username
    // can't be used to find one (resolve_login_email is closed to the browser).
    const input = identifier.trim()
    let authData
    if (input.includes('@')) {
      // P1151: never send a password sign-in without a token while the server's bot check is on (Supabase would refuse
      // it as "no captcha_token found"); the form shows the bot-check message instead.
      if (!captchaToken && (await fetchBotCheck()) === true) throw Object.assign(new Error('captcha_failed'), { code: 'captcha_failed' })
      const { data, error } = await supabase.auth.signInWithPassword({ email: input, password, options: captchaToken ? { captchaToken } : undefined })
      if (error) throw error
      authData = data
    } else {
      const { data: tokens, error: fnErr } = await supabase.functions.invoke('username-sign-in', {
        body: { username: input, password, captcha_token: captchaToken || undefined },
      })
      // Dec 2: only the function's own refusal (400) means a wrong password. A network failure, a relay error or a
      // 5xx (the server down or paused) used to show "don't match" too; now it says Ohvara can't be reached.
      if (fnErr && fnErr.context?.status !== 400) throw new Error(SERVER_DOWN)
      // P1141: the bot check refusing (no or spent token) came back as a wrong password too. The function now says
      // captcha_failed for that (the check runs before the password, so it says nothing about the account).
      if (fnErr) {
        let code = ''
        try { code = (await fnErr.context.json())?.error || '' } catch { /* no body */ }
        if (code === 'captcha_failed') throw Object.assign(new Error('captcha_failed'), { code })
      }
      if (fnErr || !tokens?.access_token) throw new Error('Invalid login credentials')
      const { data, error } = await supabase.auth.setSession(tokens)
      if (error) throw error
      authData = data
    }

    // Check if account is deactivated before allowing the session through. P1278: a recruit's sign-in can't read a table; their own page says it.
    const { data: profileData } = isRecruitToken(authData.session?.access_token) ? { data: null } : await supabase
      .from('profiles')
      .select('is_active')
      .eq('id', authData.user.id)
      .single()

    if (profileData?.is_active === false) {
      await supabase.auth.signOut()
      throw new Error('Your account has been deactivated. Contact your administrator.')
    }
    // P970 — a real login starts the 7-day clock (and the idle one).
    const st = stampStore()
    if (st) markLogin(st, authData.user.id, Date.now())
    markHere(authData.user.id)   // P1278
  }

  async function signOut() {
    leaving.current = true
    // Prompt 775 — this phone stops getting this user's alerts.
    await stopPush()
    const st = stampStore()
    if (st) clearStamps(st)
    forgetHere()
    await supabase.auth.signOut()
  }

  // Re-fetch the current user's own profile row without the blocking loader
  // that a user-change would trigger — Settings (Prompt 226) calls this
  // after a self-service save so profile fields update in place instead of
  // requiring a full page reload (the pattern MyCommissions/RevenueTracker
  // use for the Stripe onboarding flag).
  async function refreshProfile() {
    if (!session?.user?.id) return
    await fetchProfile(session.user.id, false, session.access_token)
  }

  // Supabase's own session refresh after enrolling / removing a factor, so
  // the next assurance-level read sees the new state.
  async function refreshSession() {
    const { data } = await supabase.auth.refreshSession()
    await readAal(data?.session ?? session)
  }

  // A verified factor exists but this session hasn't passed the code step.
  const mfaRequired = !!session && aal?.next === 'aal2' && aal?.current !== 'aal2'
  const loading = session === undefined || profileLoading || (!!session && aal === undefined) || (!!session && !!profile && limitsUid !== session.user.id)

  return (
    <AuthContext.Provider value={{ session, profile, signIn, signOut, loading, refreshProfile, refreshSession, mfaRequired }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

// P929: for small shared pieces (the sample line, SampleTag) that also render outside the provider (previews, tests).
export { useOptionalAuth } from './authContext'
