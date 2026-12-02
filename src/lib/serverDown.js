// Dec 2 — sign-in when Ohvara's server can't be reached (down, paused, no network). Before this, a username sign-in
// showed "That email and password don't match" for any failure, so a paused database looked like a wrong password.
// No imports, so the tests can share it.

export const SERVER_DOWN = 'We can’t reach Ohvara right now. Your password wasn’t checked. Try again in a few minutes.'

// supabase-js network failures: "Failed to fetch" (Chrome), "Load failed" (Safari), "NetworkError …" (Firefox),
// AuthRetryableFetchError, or an auth error with a 5xx / 0 status.
export function isServerDown(err) {
  if (!err) return false
  if (err.message === SERVER_DOWN) return true
  if (err.name === 'AuthRetryableFetchError') return true
  const status = Number(err.status)
  if (status === 0 || status >= 500) return true
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(err.message || '')
}
