import { useCallback, useEffect, useMemo, useState } from 'react'
// The same styles, in the same order, as the portal's own frame (template/TemplateFrame.jsx).
import '../template/template.css'
import '../template/glass.css'
import '../template/flow.css'
import '../template/palette.css'
import '../template/fit867.css'
import '../template/p893.css'
import '../template/shell914.css'
import '../template/p969.css'
import '@fontsource/urbanist/500.css'
import '@fontsource/urbanist/600.css'
import '@fontsource/urbanist/700.css'
import MyPath from '../template/MyPath1234'
import { NoteProvider } from '../template/kit'
import { LogoWait } from '../components/shared/Loader'
import { COSTS, forState } from '../lib/path1234'
import { pathApi, readLink } from '../lib/pathApi1234'

// P1234 — /path#<private link>: a recruit's own page. No login. saintimperialgroup.com/path hands over to here.
// It shows only what my_path_view returns for that link (migration 369).
const FN = `${import.meta.env.VITE_SUPABASE_URL || ''}/functions/v1/recruit-path`

const Closed = ({ title, text, onRetry }) => (
  <div className="p34 is-bye" data-path-closed><h1>{title}</h1><p>{text}</p>
    {onRetry && <button type="button" className="p34-go" onClick={onRetry}>Try again</button>}</div>
)
export default function PathLink() {
  const [hash, setHash] = useState(() => window.location.hash)
  const link = useMemo(() => readLink(hash), [hash])
  const api = useMemo(() => link && pathApi(link.t, { url: FN }), [link])
  const [got, setGot] = useState(null) // { d } | { bad } | { err }
  const load = useCallback(quiet => api?.view().then(d => setGot({ d }), e => setGot(g => (e.code === 'bad_link' ? { bad: e.message } : quiet && g?.d ? g : { err: e.message }))), [api])

  useEffect(() => {
    const on = () => { setGot(null); setHash(window.location.hash) }
    window.addEventListener('hashchange', on)
    // a private page: not for search engines, and links out never say where they came from
    const tags = [['robots', 'noindex, nofollow'], ['referrer', 'no-referrer']].map(([name, content]) => Object.assign(document.head.appendChild(document.createElement('meta')), { name, content }))
    const was = document.title; document.title = 'My path'
    return () => { window.removeEventListener('hashchange', on); tags.forEach(t => t.remove()); document.title = was }
  }, [])
  // Another phone, or their leader, may have changed something: fresh whenever they come back to it.
  useEffect(() => {
    if (!api) return undefined
    load()
    const on = () => { if (document.visibilityState === 'visible') load(true) }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [api, load])

  const keep = async p => { const d = await p; setGot({ d }) }
  const d = got?.d
  return (
    <NoteProvider>
      <main className="tp p34-page">
        {!link || got?.bad ? <Closed title="This link doesn’t work" text="Open the newest email from us, or ask your leader for a new link." />
          : got?.err ? <Closed title="We couldn’t open your page" text={got.err} onRetry={() => { setGot(null); load() }} />
            : !d ? <LogoWait size="page" onRetry={() => load()} />
              : <MyPath me={forState(d.me)} rules={d.rules} group={d.group} costs={COSTS} sheet={link.open === 'stop' ? 'stop' : null} api={{
                save: c => keep(api.save(c)), addFile: (kind, f) => keep(api.addFile(kind, f)),
                openFile: async f => { const { url } = await api.file(f.id); window.location.assign(url) },
              }} />}
      </main>
    </NoteProvider>
  )
}
