import { ActivityView } from '../template/Activity1231'
import { SubPage } from '../template/m/AppKit'

// P1231 — the admin's Activity: everyone, with a person filter. Desktop page and phone screen.
export const ActivityPage = () => <ActivityView scope="admin" />
export function AActivityAdm() {
  return <SubPage big title="Activity" line="What everyone did"><ActivityView scope="admin" phone /></SubPage>
}
