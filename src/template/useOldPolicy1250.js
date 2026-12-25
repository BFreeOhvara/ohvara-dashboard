// P1250 — the agent's old-policy cards: my_old_policies. Null = not on for them, and nothing shows. Sample: oldPolicySample1250.js.
import { OLD } from '../hooks/oldPolicyReal1250'
import { useKept } from '../hooks/useKept'
import { useDataSource } from './data'
import { oldOn, SAMPLE_OLD } from './oldPolicySample1250'

export function useOldPolicies(on = true) {
  const real = useDataSource() === 'real', api = real ? OLD : SAMPLE_OLD
  return { ...useKept(real ? 'old-policies' : `old-policies-sample-${oldOn()}`, api.mine, on), api, real }
}
