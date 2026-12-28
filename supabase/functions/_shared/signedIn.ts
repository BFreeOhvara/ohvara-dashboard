// P1278: which sign-in a token is, once auth.getUser has said the token is good. Only one made with the account's password counts: with Google, Apple or a
// one-time link, the password on the account may be somebody else's (licensed_here and licensed_google in the database look after that). And only when the page
// says that password was typed in this browser (here): a link can sign a browser in to an account somebody else made.
export function passwordSession(jwt: string, here: unknown): string | null {
  if (here !== true) return null
  try {
    const part = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), c => c.charCodeAt(0))))
    const how = (Array.isArray(p.amr) ? p.amr : []).map((a: { method?: string } | string) => (typeof a === 'string' ? a : a?.method))
    return how.includes('password') && !how.includes('oauth') && typeof p.session_id === 'string' ? p.session_id : null
  } catch { return null }
}
