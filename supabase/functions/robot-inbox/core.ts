// robot-inbox rules (P1248). Pure: the key and the Resend call come in from index.ts. Tests: core.test.ts.
//
// The robot tester reads its own test emails here. Everything received at notices.ohvara.com sits in one Resend list, and nearly all
// of it is agents' carrier notices, so: only the service role may ask, an email counts only when EVERY address on it is a robot's,
// and the words of any other email are never even fetched. Nothing is logged. Mail is only read, never changed.
export type Api = (path: string) => Promise<{ ok: boolean; status: number; json: Record<string, unknown> }>
export type Mail = { to: string; from: string; subject: string; at: string; text: string; links: string[] }

// Dots, never a dash: a dash is an agent's own payment address.
export const ROBOT = /^robot\.[a-z0-9]+(\.[a-z0-9]+)*@notices\.ohvara\.com$/
const PAGE = 100, PAGES = 5, MOST = 10, DAY = 864e5

const bare = (s: unknown) => { const t = String((s as { email?: string })?.email ?? s ?? ''); return (/<([^<>]*)>\s*$/.exec(t)?.[1] ?? t).trim().toLowerCase() }
const listOf = (v: unknown) => (v == null || v === '' ? [] : [v].flat()).map(bare)
// The robot it was sent to, or null when anyone else is on it anywhere.
export function robotOf(m: Record<string, unknown>, want: string | null = null): string | null {
  const to = listOf(m.to), all = [...to, ...listOf(m.cc), ...listOf(m.bcc), ...listOf(m.received_for)]
  if (!to.length || !all.every(a => ROBOT.test(a))) return null
  return want ? (to.includes(want) ? want : null) : to[0]
}

const plain = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' } as Record<string, string>)[k])
export const wordsOf = (html: string) => plain(html.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|h\d|li)>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
export function linksOf(text: string, html: string): string[] {
  const inHtml = [...html.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(m => plain(m[1] ?? m[2]))
  const inText = (text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []).map(l => l.replace(/[.,;:!?]+$/, ''))
  return [...new Set([...inHtml, ...inText].filter(l => /^https?:\/\//i.test(l)))]
}

// The server's own keys: the one every function has, plus the new-style ones (sb_secret_...), which Supabase hands over as a small
// JSON list. The old-style keys are switched off on this project, so the robot's key is one of these.
export function serverKeys(one: string | undefined, many: string | undefined): string[] {
  let more: unknown[] = []
  try { more = Object.values(JSON.parse(many || '{}') ?? {}) } catch { /* not a list */ }
  return [one, ...more].filter((k): k is string => typeof k === 'string' && k.length > 20)
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

// POST { to?, since? } → { mails: [{ to, from, subject, at, text, links }] }, newest first. since: an ISO time, at most a week back.
export async function handle(req: Request, keys: string[], api: Api | null, now = Date.now()): Promise<Response> {
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, ''), sent = req.headers.get('apikey') ?? ''
  if (!keys.some(k => k && (bearer === k || sent === k))) return json(401, { error: 'Unauthorized' })
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  if (!api) return json(503, { error: 'RESEND_API_KEY missing' })
  let b: { to?: unknown; since?: unknown } | null
  try { b = await req.json() } catch { return json(400, { error: 'Invalid request body' }) }
  const want = b?.to == null ? null : String(b.to).trim().toLowerCase()
  if (want !== null && !ROBOT.test(want)) return json(400, { error: 'Only a robot’s own address' })
  const asked = b?.since == null ? now - DAY : Date.parse(String(b.since))
  if (Number.isNaN(asked)) return json(400, { error: 'since is not a time' })
  const from = Math.max(asked, now - 7 * DAY)

  const mine: { id: string; to: string }[] = []
  for (let page = 0, after = ''; page < PAGES; page++) {
    const r = await api(`/emails/receiving?limit=${PAGE}${after && `&after=${encodeURIComponent(after)}`}`)
    if (!r.ok) return json(502, { error: `Resend answered ${r.status}` })
    const rows = (Array.isArray(r.json.data) ? r.json.data : []) as Record<string, unknown>[]
    for (const m of rows) {
      const to = robotOf(m, want)
      if (to && Date.parse(String(m.created_at)) >= from) mine.push({ id: String(m.id), to })
    }
    after = String(rows.at(-1)?.id ?? '')
    if (!after || r.json.has_more !== true || Date.parse(String(rows.at(-1)!.created_at)) < from) break
  }

  const mails: Mail[] = []
  for (const { id, to } of mine.slice(0, MOST)) {
    const r = await api(`/emails/receiving/${encodeURIComponent(id)}`)
    if (!r.ok) return json(502, { error: `Resend answered ${r.status}` })
    if (robotOf(r.json, to) !== to) continue   // the full email can name someone the list didn't
    const html = String(r.json.html ?? ''), text = String(r.json.text ?? '')
    mails.push({ to, from: String(r.json.from ?? ''), subject: String(r.json.subject ?? ''), at: String(r.json.created_at ?? ''), text: text.trim() || wordsOf(html), links: linksOf(text, html) })
  }
  return json(200, { mails: mails.sort((a, z) => Date.parse(z.at) - Date.parse(a.at)) })
}
