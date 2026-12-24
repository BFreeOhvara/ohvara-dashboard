// P1241 — the call sheet's data and whether it's open, for every place it opens from. Off (and nothing shown) until the
// agent's team is switched on.
import { useSyncExternalStore } from 'react'
import { realSheets } from '../hooks/callSheetReal1241'
import { useDataSource } from './data'
import { useAccount } from './kit'
import { sampleSheets } from './callSheetSample1241'

const NONE = { get: () => OFF, sub: () => () => {} }
const OFF = { on: false, ready: false, sheets: {}, open: null, view: null, refused: {}, known: {}, save: 'saved' }
export function useCallSheets() {
  const real = useDataSource() === 'real'
  const user = useAccount()?.id
  const store = real ? (user ? realSheets(user) : null) : sampleSheets()
  const s = useSyncExternalStore((store || NONE).sub, (store || NONE).get, (store || NONE).get)
  return { ...s, store, real }
}
// The sheet's result for a Dialer call that just ended ('sold' | 'follow_up' | 'not_interested'), so nobody is asked twice.
export function sheetResult(sheets, call) {
  const s = call?.lead_id && Object.values(sheets).find(x => x.lead_id === call.lead_id && !x.with_sheet)
  if (!s?.done_at || !call.connected_at || Date.parse(s.done_at) < Date.parse(call.connected_at)) return null
  return s.status === 'sold' ? 'sold' : s.status === 'not_sold' ? (s.next_at ? 'follow_up' : 'not_interested') : null
}
