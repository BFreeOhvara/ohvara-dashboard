// For tests only: a small Stripe that keeps plans, cards and payments the way Stripe's docs say it does, so a delete can be
// run from start to end without a real one. It answers at the fetch level, so what we send is checked too.
import { stripeClient } from './fulfillmentPayouts.ts'

export type World = {
  schedules?: any[]; subscriptions?: any[]; cards?: any[]; payments?: any[]
  // Runs before each call; throw to be unreachable, or change something first (a payment going through in the same second).
  before?: (call: { n: number; method: string; path: string; params: Record<string, string> }, w: World) => void
  pageSize?: number
}

export function stripeStandIn(w: World) {
  const calls: string[] = []
  const billed: string[] = []   // a plan that was ended with a last bill or a credit: never what a delete does
  const no = (status: number, code: string, message: string) => new Response(JSON.stringify({ error: { code, message, type: 'invalid_request_error' } }), { status })
  const ok = (x: unknown) => new Response(JSON.stringify(x), { status: 200 })
  const fetchLike = (async (input: any, init: any = {}) => {
    const url = new URL(String(input))
    const path = url.pathname.replace('/v1/', '')
    const method = init.method || 'GET'
    const params = Object.fromEntries(method === 'GET' ? url.searchParams : new URLSearchParams(String(init.body ?? '')))
    calls.push(`${method} ${path}`)
    w.before?.({ n: calls.length, method, path, params }, w)
    const list = (rows: any[]) => {
      const size = Math.min(Number(params.limit || 10), w.pageSize ?? 100)
      const from = params.starting_after ? rows.findIndex(r => r.id === params.starting_after) + 1 : 0
      return ok({ object: 'list', data: rows.slice(from, from + size), has_more: rows.length > from + size })
    }
    const [kind, id, act] = path.split('/')
    const mine = (rows: any[] = []) => rows.filter(r => r.customer === params.customer)
    if (kind === 'subscription_schedules') {
      if (!id) return list(mine(w.schedules))
      const s = w.schedules?.find(x => x.id === id)
      if (!s) return no(404, 'resource_missing', 'No such schedule')
      if (act === 'cancel') {
        if (!['not_started', 'active'].includes(s.status)) return no(400, 'subscription_schedule_status', `You cannot cancel a subscription schedule that is currently in the ${s.status} status.`)
        if (params.invoice_now !== 'false' || params.prorate !== 'false') billed.push(id)
        s.status = 'canceled'
        const sub = w.subscriptions?.find(x => x.id === s.subscription)
        if (sub) sub.status = 'canceled'
      }
      return ok(s)
    }
    if (kind === 'subscriptions') {
      if (!id) return list(mine(w.subscriptions).filter(s => s.status !== 'canceled'))
      const s = w.subscriptions?.find(x => x.id === id)
      if (!s || (method === 'DELETE' && s.status === 'canceled')) return no(404, 'resource_missing', `No such subscription: '${id}'`)
      if (method === 'DELETE') { if (params.invoice_now === 'true' || params.prorate === 'true') billed.push(id); s.status = 'canceled' }
      return ok(s)
    }
    if (kind === 'customers' && act === 'payment_methods') return list((w.cards ?? []).filter(c => c.customer === id))
    if (kind === 'payment_methods') {
      const c = w.cards?.find(x => x.id === id)
      if (!c) return no(404, 'resource_missing', 'No such PaymentMethod')
      if (act === 'detach') {
        if (!c.customer) return no(400, 'payment_method_unexpected_state', 'The payment method you provided is not attached to a customer so detachment is impossible.')
        c.customer = null
      }
      return ok(c)
    }
    if (kind === 'payment_intents') {
      if (!id) return list(mine(w.payments).filter(p => !params['created[gte]'] || p.created >= Number(params['created[gte]'])))
      const p = w.payments?.find(x => x.id === id)
      if (!p) return no(404, 'resource_missing', 'No such payment_intent')
      if (act === 'cancel') {
        if (!/^requires_/.test(p.status)) return no(400, 'payment_intent_unexpected_state', `You cannot cancel this PaymentIntent because it has a status of ${p.status}.`)
        p.status = 'canceled'
      }
      return ok(p)
    }
    return no(404, 'unknown', `not in the stand-in: ${method} ${path}`)
  }) as typeof fetch
  return { stripe: stripeClient('sk_test_stand_in', fetchLike), fetch: fetchLike, calls, billed, w }
}
