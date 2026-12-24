import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSampleActions } from './data'
import { useNote } from './kit'
import { paths } from './paths'
import { useProducts } from './useProducts'
import { isNativeApp, openExternal, webUrl } from '../lib/native'
import { addResultWords, failWords } from './productsView'

const billingAdd = product => `${paths.billing()}?add=${product}`

// Import leads: opens Leads → Import leads when Your own leads is on, else adds it (free) first. P1160: no card step to
// add it. Drafts stay free; Start list keeps its card check.
export function useStartList() {
  const { addProduct } = useSampleActions()
  const { has } = useProducts()
  const navigate = useNavigate()
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const go = () => navigate(`${paths.leads()}?react=1`)
  const start = async () => {
    if (has('reactivation')) return go()
    if (isNativeApp()) return openExternal(webUrl(billingAdd('reactivation')))
    setBusy(true)
    try {
      const r = await addProduct({ product: 'reactivation' })
      const w = addResultWords(r, 'Your own leads')
      setBusy(false)
      if (!w.ok) return note.bad(w.text)
      note('Your own leads added. Free to upload. Campaigns run on your weekly Dialer + Text campaign')
      go()
    } catch (e) { setBusy(false); note.bad(failWords(e)) }
  }
  return [busy, start]
}
