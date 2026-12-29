// P1171 — the phone Search's pages and actions (agent side), above the leads and clients it already finds: the same
// index as the desktop search (findIndex.js agentIndex, phone build), the same matcher (lib/finder.js), and for Team
// Leaders and agency owners the team's numbers. Empty: suggestions and recent searches.
import { useState } from 'react'
import { Zap, LayoutGrid, TrendingUp, Sparkles, History, ChevronRight, CircleHelp } from 'lucide-react'
import { rank, addRecent } from '../../lib/finder.js'
import { useCallSheets } from '../useCallSheet1241'
import { useDeals } from '../useDeals1282'
import { suggestions } from '../findIndex.js'
import { useAgentIndex } from '../useAgentFind'
import { useHelpOn } from '../useHelp1255'
import { TeamNumbers } from '../AgentFind'
import { useTeamTab } from '../useTeamPage'
import { useTheme } from '../../hooks/useTheme'
import { useAccount } from '../kit'
import { paths } from '../paths'
import { useApp } from './AppKit'
import '../find1171.css'

const ICON = { answer: TrendingUp, action: Zap, page: LayoutGrid, help: CircleHelp }
const readRecent = key => { try { const v = JSON.parse(window.localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }

function List({ q, setQ, answers }) {
  const app = useApp()
  const account = useAccount()
  const [theme, setTheme] = useTheme()
  const index = useAgentIndex({ theme, phone: true })
  const key = `ov-find-recent:agent:${account?.id || 'sample'}`
  const [recent, setRecent] = useState(() => readRecent(key))
  // What a row does on the phone: the phone's own screens for Import and Help, the theme, sign out; else its address.
  const sheets = useCallSheets(), deals = useDeals()
  const acts = {
    ...(sheets.on ? { sheet: () => sheets.store.open({ came: 'new' }), quick: () => sheets.store.quickly(), sheets: () => sheets.store.list() } : null),
    ...(deals.on ? { deal: () => deals.store.open(), deals: () => deals.store.showList(true) } : null),
    import: () => app.openSub('import'),
    help: e => app.openSub('help', e?.ask ? { ask: e.ask } : {}),
    ...(useHelpOn() ? { book: () => app.open(`${paths.calendar()}?book=1`) } : null), // P1255: it was missing from the phone's search
    theme: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    ...(account?.signOut ? { signout: () => account.signOut() } : null),
  }
  const runOf = e => acts[e.phoneAct || e.act]
  const all = [...answers, ...index].filter(e => !e.act || runOf(e) || e.to)
  const n = q.trim()
  const rows = n ? rank(all, n).slice(0, 7) : suggestions(all)
  const choose = e => {
    if (n) { const next = addRecent(recent, n); setRecent(next); try { window.localStorage.setItem(key, JSON.stringify(next)) } catch { /* private window */ } }
    const run = runOf(e)
    if (run) run(e)
    else if (e.to) app.open(e.to)
  }
  return (
    <>
      {rows.length > 0 && <p className="ma-cap is-out">{n ? 'Pages and actions' : 'Suggestions'}</p>}
      <div className="ma-find" data-find-list>
        {rows.map(e => {
          const Icon = n ? ICON[e.kind] || LayoutGrid : Sparkles
          return (
            <button key={e.id} type="button" className="ma-find-r ma-press" data-entry={e.id} onClick={() => choose(e)}>
              <span className="ma-find-ic"><Icon size={16} aria-hidden="true" /></span>
              <span className="ma-grow"><b>{e.suggestTitle && !n ? e.suggestTitle : e.title}{e.value != null && <>: <span className={e.money ? 'tp-money' : 'tp-num'}>{e.value}</span></>}{e.soon && <em className="fx-pal-tag" data-soon>Coming soon</em>}</b>{e.sub && <small>{e.sub}</small>}</span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          )
        })}
      </div>
      {!n && recent.length > 0 && <>
        <p className="ma-cap is-out">Recent searches</p>
        <div className="ma-find-recent">
          {recent.map(t => <button key={t} type="button" className="ma-fchip ma-press" onClick={() => setQ(t)}><History size={14} aria-hidden="true" /> {t}</button>)}
        </div>
      </>}
    </>
  )
}

// P1230: one List, kept while the team's numbers load beside it (AgentFind.jsx TeamNumbers says why)
const NONE = []
export default function PhoneFind({ q, setQ }) {
  const team = useTeamTab().show
  const [answers, setAnswers] = useState(NONE)
  return <>{team && <TeamNumbers onRows={setAnswers} />}<List q={q} setQ={setQ} answers={team ? answers : NONE} /></>
}
