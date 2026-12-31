import { useState } from 'react'
import { useSampleActions, useSampleBilling, useSampleSettings } from '../data'
import { Drawer, useNote } from '../kit'
import { FreshLeadsCard } from '../FreshLeads1119'
import { SpendSliders } from '../PlanBuilder'
import { bandOf, dailyTotal, openSlotsPerWeek, planOf, spendOk } from '../spendPlan'

// P1298 — fresh leads: what they brought in, and what they spend on them a day. One tap deeper on Leads (and /leads?spend=1).
export default function Spend({ onClose }) {
  const { data: billing } = useSampleBilling(), { data: settings } = useSampleSettings(), { setSpend } = useSampleActions(), note = useNote(), was = dailyTotal(billing.spend), [spend, setDraft] = useState({ daily: was })
  return (
    <Drawer open onClose={onClose} title="Fresh leads" sub="What they brought in, and what you spend a day"
      footer={<button type="button" className="tp-primary fx-accent" disabled={!spendOk(billing.plan, spend)} onClick={() => { setSpend(spend); note('Lead spend saved. It starts tomorrow'); onClose() }}>Save lead spend</button>}>
      <FreshLeadsCard className="nw-in" />
      <p className="nw-hint">A change starts tomorrow at 12:00 AM your time.</p>
      <SpendSliders spend={spend} onSpend={setDraft} plan={billing.plan} mode="both" id="nw-spend" openSlots={openSlotsPerWeek(settings.week)} band={{ tier: planOf(billing), ...bandOf(planOf(billing)) }} />
    </Drawer>
  )
}
