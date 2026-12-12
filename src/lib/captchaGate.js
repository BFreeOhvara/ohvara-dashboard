// P1141 (Brayden, Dec 9) — hands out bot-check (Turnstile) tokens to the sign-in, sign-up, invite and reset forms.
// The first Sign in click used to go out with no token (Turnstile was still working on it) and came back as "wrong
// password". A form now calls getToken() right when it sends: it waits for a ready token, hands it out once (a
// token works once) and starts the next one, so a retry never reuses a spent token. It rejects with CAPTCHA_FAILED
// if the check fails or doesn't finish in time, and gives '' when the bot check is off (nothing to send).

export const CAPTCHA_FAILED = 'captcha_failed'
export const CAPTCHA_WAIT_MS = 15_000

export const captchaFail = () => Object.assign(new Error(CAPTCHA_FAILED), { code: CAPTCHA_FAILED })

// Is this error the bot check refusing (ours, Supabase's, or an edge function passing it on)?
export function isCaptchaError(err) {
  return err?.code === CAPTCHA_FAILED || /captcha/i.test(err?.message || '')
}

// mode: 'asking' (is the check on?) → 'off' | 'loading' (widget coming) → 'ready'; 'error' after a failed check;
// 'broken' (P1151) when the server's check is on but this build has no site key, so no token can ever come.
// restart() is the widget's reset (starts the next token); retry() is called on a click after a failed check.
export function makeTokenGate({ waitMs = CAPTCHA_WAIT_MS } = {}) {
  let mode = 'asking'
  let token = ''
  let waiters = []
  let restart = () => {}
  let retry = () => {}
  const settle = (t, err) => { const w = waiters; waiters = []; w.forEach(x => (err ? x.reject(err) : x.resolve(t))) }
  const wrap = (resolve, reject) => { const w = {}; w.resolve = v => { clearTimeout(w.timer); resolve(v) }; w.reject = e => { clearTimeout(w.timer); reject(e) }; return w }
  const spend = () => { token = ''; restart() }
  return {
    get mode() { return mode },
    bind(fns) { restart = fns.restart || restart; retry = fns.retry || retry },
    off() { mode = 'off'; settle('') },
    broken() { mode = 'broken'; token = ''; settle('', captchaFail()) },
    loading() { mode = 'loading' },
    ready() { if (mode !== 'off') mode = 'ready' },
    // A new token from the widget: the first waiter takes it (and it's spent at once); otherwise it's kept.
    give(t) {
      mode = 'ready'
      if (!waiters.length) { token = t; return }
      const [first, ...rest] = waiters
      waiters = []
      first.resolve(t)
      rest.forEach(x => x.reject(captchaFail()))
      spend()
    },
    expire() { token = '' },
    fail() { token = ''; mode = 'error'; settle('', captchaFail()) },
    getToken() {
      if (mode === 'off') return Promise.resolve('')
      if (mode === 'broken') return Promise.reject(captchaFail())
      if (mode === 'ready' && token) { const t = token; spend(); return Promise.resolve(t) }
      if (mode === 'error') retry()
      return new Promise((resolve, reject) => {
        const w = wrap(resolve, reject)
        waiters.push(w)
        w.timer = setTimeout(() => {
          if (!waiters.includes(w)) return
          waiters = waiters.filter(x => x !== w)
          reject(captchaFail())
        }, waitMs)
      })
    },
  }
}
