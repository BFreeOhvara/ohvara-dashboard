// P1234 — how the recruit's page talks to the server (supabase/functions/recruit-path). No sign-in: the private link is the key.
// The link is <site>/path#<64 letters>, optionally ".stop" at the end. What's after the # never leaves the browser by itself.
export function readLink(hash) {
  const m = /^#?([0-9a-f]{64})(?:\.([a-z]+))?$/.exec(String(hash || '').trim())
  return m ? { t: m[1], open: m[2] || null } : null
}
// What a leader copies or replaces: the same address the email carries.
export const pathUrl = token => `https://saintimperialgroup.com/path#${token}`
const WAIT = 'We couldn’t reach us just now. Check your signal and try again.'
export const pathApi = (t, { url, fetch: f = globalThis.fetch, zone = Intl.DateTimeFormat().resolvedOptions().timeZone } = {}) => {
  const call = async (action, body = {}) => {
    let r, d
    try { r = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, t, tz: zone, ...body }) }); d = await r.json() } catch { throw new Error(WAIT) }
    if (!r.ok) throw Object.assign(new Error(d?.error || WAIT), { code: d?.code || null })
    return d
  }
  return {
    view: () => call('view'),
    save: change => call('save', { change }),
    file: id => call('file', { id }),
    async addFile(kind, file) {
      if (file.size > 10 * 1024 * 1024) throw new Error('That file is over 10 MB. Try a smaller photo.')
      const up = await call('file_new', { kind, name: file.name, type: file.type })
      let ok = false
      try { ok = (await f(up.url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })).ok } catch { /* said below */ }
      if (!ok) throw new Error('That file didn’t upload. Try again.')
      return call('file_done', { id: up.id })
    },
  }
}
