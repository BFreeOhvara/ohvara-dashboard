// P1243 — where the Pay page's month comes from: my_pay. Null = not on for them, and there is no tab, page, search row or Help answer.
// Sample portal: paySample1243.js.
import { useEffect, useState } from 'react'
import { PAY } from '../hooks/payReal1243'
import { useKept } from '../hooks/useKept'
import { useDataSource } from './data'
import { payOn, SAMPLE_PAY } from './paySample1243.js'

export const thisMonth = () => `${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }).slice(0, 7)}-01`
// src: where the data is from when the page isn't inside the agent's own portal (the owner's page in Admin, P1284).
export function usePay(month = thisMonth(), on = true, src = null) {
  const here = useDataSource(), real = (src || here) === 'real', api = real ? PAY : SAMPLE_PAY
  return { ...useKept(real ? `pay-${month}` : `pay-sample-${payOn()}-${month}`, () => api.load(month), on), api, real }
}
// An admin's look at somebody's page (pay_look): written down before anything comes back, read only, and gone when it's closed.
export function usePayLook(look, month) {
  const [s, setS] = useState({ data: null, error: null, said: false, loading: true }), [n, setN] = useState(0)
  useEffect(() => {
    if (!look) return undefined
    let on = true
    look.load(look.id, look.why, month).then(data => on && setS({ data, error: null, loading: false }), e => on && setS({ data: null, error: e.message, said: /^(P0001|22023|42501)$/.test(e.code || ''), loading: false }))   // said: our own words, so they're shown
    return () => { on = false }
  }, [look, month, n])
  return { ...s, reload: () => setN(k => k + 1), put: data => setS({ data, error: null, loading: false }), api: null }
}
export const usePayOn = () => !!usePay().data
// P1284: what a carrier really sells, names only, for Submit a deal. null = Pay is off for them, or that carrier isn't in Eterna's grid, so the
// everyday list stays. undefined = on its way.
export function useCarrierProducts(carrier) {
  const { data, loading, api, real } = usePay(), on = !!data && !!carrier
  const r = useKept(`pay-products-${real ? '' : 'sample-'}${carrier || ''}`, () => api.products(carrier), on)
  return !carrier || r.error ? null : loading || (on && r.loading) ? undefined : r.data?.length ? r.data : null
}
