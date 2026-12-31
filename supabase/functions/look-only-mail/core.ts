// P1288 — the "set a new password" email of an account that only looks (profiles.ghost). Supabase's own reset link runs out within the hour; this one works
// for 7 days, or until the new password is in.
//
//   { action: 'send', to }  the server only (x-ohvara-cron): the account's sign-in moves to that address and the email goes there. The address is typed when it's
//                           sent, never kept here.
//   { action: 'open', k }   anybody with the link from that email → { token }, good for one sign-in on the reset page. Opening the page asks for it, so a mail
//                           program that looks at links first uses nothing up, and the same link gives another one until the password is set.
//
// Nobody else's account can be reached from here: both only know accounts with that flag whose real side is still shut (ghost_real_at is empty).
export const LIVES_MS = 7 * 24 * 3600e3

export type Account = { id: string; email: string; username: string | null }
export interface Deps {
  server(req: Request): Promise<boolean>
  waiting(id?: string): Promise<Account[]>                                    // look-only accounts that still need a new password
  move(id: string, to: string): Promise<void>                                 // its sign-in address, already confirmed
  keep(id: string, hash: string, until: string): Promise<void>
  find(hash: string): Promise<{ user_id: string; expires_at: string } | null>
  oneSignIn(email: string): Promise<string>
  tooMany(req: Request): Promise<boolean>
  mail(to: string, m: { subject: string; html: string; text: string }): Promise<boolean>
  base: string
  now(): number
}

export const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function sha256Hex(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('')
}
const newKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const safe = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

export function words(link: string, base: string, username: string | null) {
  const href = safe(link), font = "font-family:'Segoe UI',Helvetica,Arial,sans-serif;"
  const after = username ? `Then you sign in with the username ${username} and your new password.` : 'Then you sign in with this email and your new password.'
  return {
    subject: 'Set a new password for your test account',
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>Set a new password</title></head>`
      + `<body style="margin:0;padding:0;background:#EEF1F5;${font}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#EEF1F5" style="background:#EEF1F5"><tr><td align="center" style="padding:32px 16px">`
      + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden">`
      + `<tr><td align="center" bgcolor="#0A1F44" style="background:#0A1F44;padding:40px 36px 44px;text-align:center"><img src="${base}/email/ohvara-logo-email.png" width="64" height="64" alt="Ohvara" style="display:block;margin:0 auto;border:0;outline:none;width:64px;height:64px">`
      + `<div style="${font}font-size:28px;font-weight:700;line-height:1.2;color:#FFFFFF;margin:26px 0 10px">Set a new password</div>`
      + `<div style="${font}font-size:16px;line-height:1.5;color:#C4CFE3;margin-bottom:28px">For your test account. Once it's set, the account shows the real portal. It only looks, so nothing can be saved or sent from it.</div>`
      + `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto"><tr><td align="center" bgcolor="#00BFA6" style="background:#00BFA6;border-radius:999px"><a href="${href}" style="${font}display:inline-block;padding:15px 34px;font-size:16px;font-weight:700;color:#0A1F44;text-decoration:none;border-radius:999px">Set the password</a></td></tr></table></td></tr>`
      + `<tr><td align="center" style="padding:26px 36px 34px;text-align:center"><div style="${font}font-size:14px;line-height:1.5;color:#3B4658">${safe(after)}</div><div style="${font}font-size:14px;line-height:1.5;color:#3B4658;margin-top:6px">This link works for 7 days.</div>`
      + `<div style="height:1px;line-height:1px;font-size:1px;background:#E3E8EF;margin:22px 0">&nbsp;</div><div style="${font}font-size:12px;line-height:1.6;color:#6B778A">Button not working? Paste this link into your browser:<br><a href="${href}" style="color:#0A1F44;word-break:break-all">${href}</a></div>`
      + `</td></tr></table><div style="${font}font-size:12px;color:#8A94A6;text-align:center;margin-top:18px">Sent by Ohvara · Questions? <a href="mailto:support@ohvara.com" style="color:#8A94A6">support@ohvara.com</a></div></td></tr></table></body></html>`,
    text: `Set a new password for your test account: ${link}\n\nOnce it's set, the account shows the real portal. It only looks, so nothing can be saved or sent from it.\n${after}\n\nThis link works for 7 days.`,
  }
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  // deno-lint-ignore no-explicit-any
  let b: any = {}
  try { b = await req.json() } catch { /* nothing asked */ }

  if (b?.action === 'send') {
    if (!await d.server(req)) return json({ error: 'Not allowed' }, 403)
    const to = String(b.to ?? '').trim().toLowerCase()
    if (!EMAIL.test(to) || to.endsWith('.internal')) return json({ error: 'No address to send it to' }, 400)
    const all = await d.waiting()
    if (all.length !== 1) return json({ error: `${all.length} accounts are waiting for a new password` }, 409)      // never a guess
    const a = all[0], key = newKey()
    if (a.email !== to) await d.move(a.id, to)
    await d.keep(a.id, await sha256Hex(key), new Date(d.now() + LIVES_MS).toISOString())
    return await d.mail(to, words(`${d.base}/reset-password?k=${key}`, d.base, a.username)) ? json({ ok: true }) : json({ error: 'The email didn’t go out' }, 502)
  }

  if (b?.action === 'open') {
    const k = String(b.k ?? '')
    if (!/^[\w-]{20,100}$/.test(k)) return json({ error: 'gone' }, 400)
    if (await d.tooMany(req)) return json({ error: 'slow' }, 429)
    const row = await d.find(await sha256Hex(k))
    const a = row && Date.parse(row.expires_at) > d.now() ? (await d.waiting(row.user_id))[0] : null
    if (!a) return json({ error: 'gone' }, 400)                                                                       // too old, used, or somebody else's
    return json({ token: await d.oneSignIn(a.email) })
  }
  return json({ error: 'Unknown action' }, 400)
}
