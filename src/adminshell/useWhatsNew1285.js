import { useKept } from '../hooks/useKept'
import { TEAM } from '../hooks/teamReal'
import { WHATS_NEW } from '../lib/whatsNew1285.js'

// P1285 — when he was last here, what our team has on, and which teams have each switch (admin_whats_new). The sample admin's are made up.
const SAMPLE_TEAMS = [{ id: 'tt', name: 'CC Test Agency', test: true }, { id: 'si', name: 'Saint Imperial', test: false }]
const BOTH = ['ours', 'pay', 'retention', 'deals', 'eterna', 'path', 'own', 'news'], TEST = ['sheet', 'forms', 'handbook', 'charges'], OURS = ['athena', 'ideas']
const SAMPLE_NEW = {
  since: new Date(new Date(WHATS_NEW[0].at).getTime() - 36 * 36e5).toISOString(), ours: 'si', teams: SAMPLE_TEAMS, all: { licensed: true, delete: true },
  on: Object.fromEntries([...BOTH.map(k => [k, ['tt', 'si']]), ...TEST.map(k => [k, ['tt']]), ...OURS.map(k => [k, ['si']])]),
}
export function useWhatsNew(real) {
  const kept = useKept('whats-new', TEAM.whatsNew.load, real)
  return real ? kept : { data: SAMPLE_NEW, error: null }
}
