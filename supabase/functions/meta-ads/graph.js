// Meta Graph API client — P1119. The token is only ever put in the request; it is never logged and never in an error
// message (Meta's error text doesn't echo it, and the GET URL that carries it is never printed).
export class GraphError extends Error {
  constructor(message, { status, code, subcode } = {}) {
    super(message)
    this.name = 'GraphError'
    Object.assign(this, { status, code, subcode })
  }
}

export function graphClient({ version, token, fetchFn = fetch }) {
  if (!token) throw new GraphError('META_SYSTEM_TOKEN is not set (Supabase › Edge Functions › Secrets)')
  const base = `https://graph.facebook.com/${version}/`
  const enc = params => {
    const b = new URLSearchParams()
    for (const [k, v] of Object.entries(params || {})) {
      if (v === undefined || v === null) continue
      b.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
    }
    b.set('access_token', token)
    return b
  }
  async function call(method, path, params) {
    const body = enc(params)
    const res = method === 'GET'
      ? await fetchFn(`${base}${path}?${body}`)
      : await fetchFn(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data?.error) {
      const e = data?.error || {}
      const msg = e.error_user_msg || e.message || `Meta answered ${res.status}`
      throw new GraphError(String(msg).replaceAll(token, '[token]'), { status: res.status, code: e.code, subcode: e.error_subcode })
    }
    return data
  }
  return {
    get: (path, params) => call('GET', path, params),
    post: (path, params) => call('POST', path, params),
    // Every page of a list (insights), up to 20 pages.
    async all(path, params) {
      const out = []
      let page = await call('GET', path, params)
      for (let i = 0; i < 20; i++) {
        out.push(...(page.data || []))
        const after = page.paging?.cursors?.after
        if (!page.paging?.next || !after) break
        page = await call('GET', path, { ...params, after })
      }
      return out
    },
  }
}
