import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useProducts } from './useProducts'
import { PRICES } from '../lib/priceBook.js'

// P1114: ?add=reactivation too (Upload your own leads: card first).
const ADDABLE = ['leads', 'servicing', 'reactivation']

// Which drawer is open on Billing. ?add=leads or ?add=servicing opens that drawer (the "Add Leads" cards and the
// Billing Add rows point here); it follows the address, so a link on the page itself works too.
export function useProductPanel() {
  const { picked } = useProducts()
  const [params, setParams] = useSearchParams()
  const raw = params.get('add')
  // P990: a v3 lead plan included Servicing, so ?add=servicing opened nothing there. P1148: v4 sells it apart, so it opens.
  const want = raw === 'servicing' && picked.includes('leads') && PRICES.leadsIncludeServicing ? null : raw
  const [panel, setPanel] = useState(() => (ADDABLE.includes(want) && !picked.includes(want) ? want : null))
  const [seen, setSeen] = useState(want)
  if (want !== seen) { setSeen(want); if (ADDABLE.includes(want) && !picked.includes(want)) setPanel(want) }
  const close = () => { setPanel(null); if (raw) { const p = new URLSearchParams(params); p.delete('add'); setParams(p, { replace: true }) } }
  return [panel, setPanel, close]
}
