import { useEffect, useRef, useState } from 'react'
import { fetchBotCheck } from '../../lib/signupStatus'
import { makeTokenGate } from '../../lib/captchaGate'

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
    const g = makeTokenGate()
    if (!CAPTCHA_KEY) g.off()
    return g
  })
  const [on, setOn] = useState(false)
  const [tries, setTries] = useState(0) // a script that never loaded is fetched again on the next click

  useEffect(() => {
    if (!apiRef) return undefined
    const mine = { getToken: () => gate.getToken(), reset: () => { try { window.turnstile?.reset(id.current) } catch { /* gone */ } } }
    apiRef.current = mine
    return () => { if (apiRef.current === mine) apiRef.current = null }
  }, [apiRef, gate])

  useEffect(() => {
    if (!CAPTCHA_KEY) return undefined
    let gone = false
    fetchBotCheck().then(v => {
      if (gone) return
      if (v === false) gate.off()
      else { gate.loading(); setOn(true) }
    })
    return () => { gone = true }
  }, [gate])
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
        callback: t => gate.give(t),
        'expired-callback': () => gate.expire(),
        'error-callback': () => { gate.fail(); return true },
      })
    }).catch(() => { if (!gone) gate.fail() })
    return () => { gone = true; try { if (id.current != null) window.turnstile?.remove(id.current) } catch { /* gone */ } id.current = null }
  }, [on, tries, gate, theme])
  if (!CAPTCHA_KEY || !on) return null
  return <div ref={box} className="pa-captcha" />
}
