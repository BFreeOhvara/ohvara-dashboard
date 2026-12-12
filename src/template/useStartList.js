import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSampleActions } from './data'
import { useNote } from './kit'
import { paths } from './paths'
import { useProducts } from './useProducts'
import { isNativeApp, openExternal, webUrl } from '../lib/native'
import { addResultWords, failWords } from './productsView'

const billingAdd = product => `${paths.billing()}?add=${product}`

// Import leads: opens Leads → Import leads when Your own leads is on. P1114: adding it needs a card on file first; without
// one it opens the Your own leads drawer on Billing (card, then add). Drafts stay free; Start list keeps its card check.
export function useStartList(onAdd) {
  const { addProduct } = useSampleActions()
  const { has, b } = useProducts()
  const navigate = useNavigate()
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const go = () => navigate(`${paths.leads()}?react=1`)
  const start = async () => {
    if (has('reactivation')) return go()
    if (isNativeApp()) return openExternal(webUrl(billingAdd('reactivation')))
    if (b.card && !b.card.onFile) return onAdd ? onAdd('reactivation') : navigate(billingAdd('reactivation'))
    setBusy(true)
    try {
      const r = await addProduct({ product: 'reactivation' })
      const w = addResultWords(r, 'Your own leads')
      setBusy(false)
      if (!w.ok) return note(w.text)
      note('Your own leads added. Free to upload. Campaigns run on your weekly Dialer + Text campaign')
      go()
    } catch (e) { setBusy(false); note(failWords(e)) }
  }
  return [busy, start]
}
