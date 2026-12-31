import { useMemo } from 'react'
import { useSampleClients } from '../data'
import { useDeals } from '../useDeals1282'
import { bookOf, payDays } from './book.js'
import { useSaid } from './said'

// Every policy they sold, with the five answers (book.js), for Clients, the client page, Overview and Pay.
export const todayIs = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
export function useBook() {
  const { data: clients } = useSampleClients(), deals = useDeals(), said = useSaid(), today = todayIs()
  const rows = useMemo(() => bookOf({ clients, deals: deals.on ? deals.deals : [], said }, today), [clients, deals.on, deals.deals, said, today])
  return useMemo(() => {
    const checks = rows.filter(r => r.check), of = tab => rows.filter(r => r.tab === tab)
    return { rows, today, checks, days: payDays(rows, today), needs: of('needs'), waiting: of('waiting'), force: of('force'), closed: of('closed') }
  }, [rows, today])
}
