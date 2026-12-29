import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { isNativeApp } from './native'

// Is public sign-up open? Asks self-signup's `status` action. Fails closed:
// an error, a timeout or any answer other than open === true means closed. The
// phone app never asks (and never shows sign-up): it is always closed there.
// The server still enforces the switch; this only decides what the page shows.

// P1124: the same answer also says whether the bot check is on (bot_check: true exactly when the server has
// TURNSTILE_SECRET). Sign-in asks for that part in the phone app too, so the app starts sending a Turnstile token
// the moment the switch goes on, with no app update.

const TTL_MS = 60_000
let cached = null // { at, promise } — one in-flight ask is shared by Login, /signup and the bot check

async function ask() {
  try {
    const { data, error } = await supabase.functions.invoke('self-signup', { body: { action: 'status' } })
    if (error) return { open: false, botCheck: null, askLicensed: false }
    return { open: data?.open === true, botCheck: typeof data?.bot_check === 'boolean' ? data.bot_check : null, askLicensed: data?.ask_licensed === true }
  } catch {
    return { open: false, botCheck: null, askLicensed: false }
  }
}

function fetchStatus() {
  if (!cached || Date.now() - cached.at >= TTL_MS) cached = { at: Date.now(), promise: ask() }
  return cached.promise
}

export function fetchSignupOpen() {
  return fetchStatus().then(s => s.open)
}

// true = on, false = off, null = couldn't tell (the widget then shows, so an outage never blocks a real sign-in).
export function fetchBotCheck() {
  return fetchStatus().then(s => s.botCheck)
}

// null = still asking. open: true = open, false = closed / unknown / phone app. P1278: askLicensed = Create account and the invites ask "Are you licensed?".
// inApp: the phone app asks too (the invite windows, for that one line).
export function useSignup(inApp = false) {
  const native = isNativeApp() && !inApp
  const [now, setNow] = useState(native ? { open: false, askLicensed: false } : null)
  useEffect(() => {
    if (native) return
    let cancelled = false
    fetchStatus().then(v => { if (!cancelled) setNow(v) })
    return () => { cancelled = true }
  }, [native])
  return now
}
