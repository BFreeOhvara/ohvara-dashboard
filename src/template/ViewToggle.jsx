import { Database } from 'lucide-react'
import { useAccount, useNote, Switch } from './kit'

// P848 — the admin's own view of the data, in the avatar menu. It changes what this browser shows, never what anyone
// else sees. account.view = { mode, canPreview, setView } (useDataMode).
// P934 (Brayden, Nov 10): one compact pill toggle, "Sample info", the same pill as Preferences' toggles and the height
// of one menu row (no two-option Sample / Real control). Admins only (canPreview, lib/dataMode.js): agents and VAs
// have no view control. On = this admin sees the sample data; off = real data (P1017: the default, saved per account on
// the server by set_my_data_view). It never turns sample data on for anyone else.

// P1288: an account that only looks has it too, on the phone as a row of its own (phone).
export default function ViewToggle({ phone = false }) {
  const { view } = useAccount()
  const note = useNote()
  if (!view?.canPreview) return null
  const on = view.mode !== 'real'
  const flip = v => { view.setView(v ? 'sample' : 'real'); note(v ? 'Showing sample info, for you only' : 'Showing real data, for you only') }
  if (phone) return (
    <ul className="mx-stack">
      <li className="mx-row" role="group" aria-label="Sample info"><span className="mx-row-ic"><Database size={19} aria-hidden="true" /></span><span className="tp-grow"><b>Sample info</b><small>{on ? 'On: made-up people and numbers' : 'Off: real information'}</small></span><Switch on={on} label="Sample info" onChange={flip} /></li>
    </ul>
  )
  return (
    <div className="fx-mrow fx-mrow-sw" role="group" aria-label="Sample info">
      <Database size={17} aria-hidden="true" />
      <b className="tp-grow">Sample info</b>
      <Switch on={on} label="Sample info" onChange={flip} />
    </div>
  )
}
