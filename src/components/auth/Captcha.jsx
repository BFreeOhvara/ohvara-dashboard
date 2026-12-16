import { useEffect, useRef, useState } from 'react'
import { fetchBotCheck } from '../../lib/signupStatus'
import { makeTokenGate } from '../../lib/captchaGate'
import { reloadIfStale } from '../../lib/freshBuild'
import { isNativeApp } from '../../lib/native'
import './phoneAuth.css'

// P999 — the bot check (Cloudflare Turnstile) on sign-in, create account and forgot password. Off until the site
// key is set (VITE_TURNSTILE_SITE_KEY at build time) and Brayden turns on Supabase's bot protection with the
// matching secret: then Supabase refuses a sign-in without a token. Mostly invisible: Turnstile only shows a box
// when it isn't sure.
//
// P1124: the switch. With the site key built in, the widget still shows only once the server says the bot check is
// on (self-signup status bot_check, true exactly when TURNSTILE_SECRET is set). So the key can go into Vercel and
// Codemagic now and nothing changes for anyone; setting TURNSTILE_SECRET turns the widget on on the website and in
// every phone app at once. If the server can't be asked, the widget shows (it's harmless while Supabase isn't checking).
//
// P1141: forms ask for a token when they send: `api.current.getToken()` (see lib/captchaGate). It waits for a
// ready token, so the first click never goes out without one, and every try gets a fresh one.
//
// P1151: Nate's phone (Dec 11) sent a password sign-in with NO token and never asked the server anything: a page
// built before the site key existed, still open. Now the server is always asked; check on + no key in this build =
// the gate is 'broken' (every send stops with the bot-check message, nothing reaches Supabase) and a newer build is
// loaded. Every signed-out form also reloads onto the live build when it opens or comes back on screen.
//
// P1189 (Brayden, Dec 16: "there sometimes and not all the time"): Turnstile stays invisible unless Cloudflare wants
// a click. When it does, the box shows in one fixed card over the form's button area with one line ("Quick check
// that you're not a bot"), the same spot every time, taking no room, so nothing on the page moves. A waiting send
// doesn't time out while the card is up, a failed check retries once by itself (lib/captchaGate), and the widget is
// never touched while typing. In the phone app a build that can't pass the check asks for the live build now.

const CAPTCHA_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || ''

let loading = null
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      s.async = true
      s.onload = () => resolve(window.turnstile)
      s.onerror = () => { loading = null; reject(new Error('captcha_load_failed')) }
      document.head.appendChild(s)
    })
  }
  return loading
}

// `api` (a ref) gets { getToken(), reset() } while this widget is on the page.
export function Captcha({ api: apiRef, theme = 'auto' }) {
  const box = useRef(null)
  const id = useRef(null)
  const [gate] = useState(() => {
    return makeTokenGate()
  })
  const [on, setOn] = useState(false)
  const [tries, setTries] = useState(0) // a script that never loaded is fetched again on the next click
  const [ask, setAsk] = useState(false) // Cloudflare wants a click: the card is up

  useEffect(() => {
    if (!apiRef) return undefined
    const mine = { getToken: () => gate.getToken(), reset: () => { try { window.turnstile?.reset(id.current) } catch { /* gone */ } } }
    apiRef.current = mine
    return () => { if (apiRef.current === mine) apiRef.current = null }
  }, [apiRef, gate])

  useEffect(() => {
    let gone = false
    fetchBotCheck().then(v => {
      if (gone) return
      if (v === false) gate.off()
      else if (!CAPTCHA_KEY) {
        if (v === true) {
          gate.broken()
          if (isNativeApp()) import('../../lib/ota').then(m => m.updateNow()).catch(() => {})
          else reloadIfStale()
        } else gate.off()
      } else { gate.loading(); setOn(true) }
    })
    return () => { gone = true }
  }, [gate])
  // A signed-out page left open across a deploy moves onto the live build (web only, once per build).
  useEffect(() => {
    reloadIfStale()
    const back = () => { if (document.visibilityState === 'visible') reloadIfStale() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [])
  useEffect(() => {
    if (!CAPTCHA_KEY || !on) return undefined
    let gone = false
    gate.bind({
      restart: () => { try { if (id.current != null) window.turnstile?.reset(id.current) } catch { /* gone */ } },
      retry: () => {
        if (id.current == null) { loading = null; gate.loading(); setTries(n => n + 1); return }
        gate.ready()
        try { window.turnstile?.reset(id.current) } catch { /* gone */ }
      },
    })
    loadTurnstile().then(ts => {
      if (gone || !box.current || !ts) return
      gate.ready()
      id.current = ts.render(box.current, {
        sitekey: CAPTCHA_KEY, theme, appearance: 'interaction-only', size: 'flexible',
        callback: t => { setAsk(false); gate.give(t) },
        'expired-callback': () => gate.expire(),
        'error-callback': () => { setAsk(false); gate.fail(); return true },
        'before-interactive-callback': () => { setAsk(true); gate.hold() },
        'after-interactive-callback': () => { setAsk(false); gate.release() },
      })
    }).catch(() => { if (!gone) gate.fail() })
    return () => { gone = true; setAsk(false); try { if (id.current != null) window.turnstile?.remove(id.current) } catch { /* gone */ } id.current = null }
  }, [on, tries, gate, theme])
  if (!CAPTCHA_KEY || !on) return null
  return (
    <div className="pa-captcha" data-testid="captcha-slot">
      <div className={`pa-captcha-card${ask ? ' is-on' : ''}`} role={ask ? 'group' : undefined}
        aria-hidden={!ask} aria-label={ask ? 'Quick check that you’re not a bot' : undefined} data-testid="captcha-card">
        <p className="pa-captcha-line">Quick check that you’re not a bot</p>
        <div ref={box} className="pa-captcha-box" />
      </div>
    </div>
  )
}
