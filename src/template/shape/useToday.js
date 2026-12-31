import { useMemo } from 'react'
import { useReactivation, useSampleAppointments, useSampleLeads } from '../data'
import { hotList } from '../hotList1181.js'
import { useNoAnswer } from '../noAnswer1186'
import { onSampleDay } from './clock'
import { todayOf } from './today'

// Everybody waiting on them, once, for Overview, Leads and the dot on the Leads tab. gone = "No answer" was picked: they're off the list
// until the next try, with an Undo.
const NONE = { leads: [] }
export function useToday() {
  const rx = useReactivation(), { data: leads } = useSampleLeads(), { data: appts } = useSampleAppointments(), { leads: hotRows = [] } = rx.useHotLeads ? rx.useHotLeads() : NONE, na = useNoAnswer(rx)
  const hot = hotList(hotRows.map(h => ({ ...h, hot_at: onSampleDay(h.hot_at), called_at: onSampleDay(h.called_at) })), leads).filter(r => !na.gone(r.key))
  const keys = JSON.stringify(hot.map(h => h.key)), list = useMemo(() => todayOf({ leads, hot, appts }), [leads, appts, keys]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...list, rx, na, hot, leads, appts }
}
