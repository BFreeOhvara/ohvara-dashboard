// P1157 — the Billing page's Weekly and Monthly sections. Real: my_bills() through hooks/billsReal.js. Sample: null,
// and the page builds both from the sample billing + Dialer data (billing1148.js thisWeek / thisMonth).
import { useEffect, useState } from 'react'
import { loadMyBills } from '../hooks/billsReal'
import { useDataSource } from './data'

export function useMyBills() {
  const real = useDataSource() === 'real'
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!real) return undefined
    let alive = true
    loadMyBills().then(d => { if (alive) setData(d) }, () => {})
    return () => { alive = false }
  }, [real])
  return data
}
