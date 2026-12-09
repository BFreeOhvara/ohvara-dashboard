import { supabase } from './supabase'

// Prompt 720 — checks a password without touching the live session (signing in
// again here would replace it, and an aal2 session would drop back to aal1).
// P1007: Supabase's bot check (CAPTCHA) refuses a sign-in with no Turnstile token,
// so a throwaway sign-in from the browser always failed ("not your current
// password"). The check now runs on the server (account-email verify_password):
// it takes the email from the caller's own session and signs in with the
// service key, which Supabase lets through without a token.
export async function verifyPassword(_email, password) {
  if (!password) return false
  const { data, error } = await supabase.functions.invoke('account-email', { body: { action: 'verify_password', password } })
  return !error && data?.ok === true
}
