import { useState } from 'react'
import { ReceiptText } from 'lucide-react'
import { Drawer } from '../kit'
import { ORDERS } from './agency.js'
import { day, dollars, short } from './book.js'
import { useInAgency } from './useAgency'
import { Btn, Card } from './ui'

// P1293 — leads they ordered through their agency, with the invoice. It sits with everything else they pay for, on Billing.
export default function Orders() {
  const inside = useInAgency(), [at, setAt] = useState(null), [kept, setKept] = useState(ORDERS[0])
  if (!inside) return null
  const o = kept
  return (
    <Card title="Leads you ordered from your agency" sub="They charge you for these, not Ohvara" className="nw-orders" data-orders>
      <ul className="nw-rows">{ORDERS.map(x => (
        <li key={x.id} className="nw-row" data-order={x.id}>
          <span className="nw-row-t"><b>{x.n} {x.what[0].toLowerCase()}{x.what.slice(1)}</b><small>{short(x.on)} · {x.where} · {x.got === x.n ? 'all delivered' : `${x.got} of ${x.n} delivered`}</small></span>
          <b className="tp-money">{dollars(x.total)}</b><Btn icon={ReceiptText} onClick={() => { setKept(x); setAt(x.id) }} aria-label={`Invoice for ${short(x.on)}`} data-invoice>Invoice</Btn>
        </li>))}</ul>
      <Drawer open={!!at} center onClose={() => setAt(null)} title={`Invoice ${o.id}`} sub={day(o.on)}>
        <dl className="nw-facts nw-inv">
          <div><dt>What</dt><dd>{o.what}, {o.where}</dd></div><div><dt>How many</dt><dd className="tp-num">{o.n}</dd></div><div><dt>Each</dt><dd className="tp-money">{dollars(o.each)}</dd></div>
          <div><dt>Delivered</dt><dd className="tp-num">{o.got} of {o.n}</dd></div><div><dt>Paid</dt><dd><b className="tp-money">{dollars(o.total)}</b></dd></div>
        </dl>
      </Drawer>
    </Card>
  )
}
