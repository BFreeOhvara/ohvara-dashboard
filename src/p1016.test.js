// P1016 — the AI caller's one variable names the product. (The lead type picker, the by-type report and the admin
// list are gone since P1108: every lead is mortgage protection.) RUN: node --test src/p1016.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { DEFAULT_PRODUCT, SCRIPT, SCREEN_LINE, retellLlm, retellPrompt } from '../supabase/functions/ai-caller/retellSpec.js'

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('AI caller: one script, one variable names the product', () => {
  assert.equal(DEFAULT_PRODUCT, 'mortgage protection')
  assert.match(SCRIPT.open, /about the \{\{product\}\} coverage you looked at\.$/)
  assert.match(SCREEN_LINE, /about the \{\{product\}\} information/)
  assert.doesNotMatch(retellPrompt(), /mortgage protection (form|information)/)
  assert.equal(retellLlm({ prompt: 'x', url: 'https://x.test/h' }).default_dynamic_variables.product, 'mortgage protection')
  assert.match(src('../supabase/functions/ai-caller/index.ts'), /coverage_words_for_lead/)
})

test('P1108: no lead type picker or label in the portal', () => {
  for (const f of ['./template/LeadTypeCard.jsx', './components/agent/LeadTypePicker.jsx', './adminshell/screens/LeadTypes1016.jsx', './lib/coverageTypes.js', './hooks/useLeadTypes.js']) {
    assert.equal(existsSync(new URL(f, import.meta.url)), false, `${f} is gone`)
  }
  // P1123: Leads and Import leads show a lead type again (agents' own lists can be any type); sign-up, settings and the
  // fresh-lead admin screens still don't (fresh leads stay mortgage protection only).
  for (const f of ['./components/agent/SignupDetails.jsx', './template/screens/Settings.jsx', './template/m/ASettings.jsx', './adminshell/screens/Leads.jsx', './adminshell/screens/Agents.jsx']) {
    assert.doesNotMatch(src(f), /Lead type|lead-type|LeadType|coverage_type/, f)
  }
})
