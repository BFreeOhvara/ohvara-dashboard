import { useMemo, useRef, useState } from 'react'
import { Upload, CircleCheck } from 'lucide-react'
import { Drawer, Chip } from './kit'
import { Select } from './Select'
import { parseFile, previewImport, KINDS } from '../lib/trackerImport1223.js'

// P1223 — admin only: bring in Eterna's Contracting Status or Agent 360 export, or the team's Onboarding sheet. The
// file is read here, shown as new / changed / couldn't match, and saved only on the button. Unsure matches are asked.
const MAX = 5 * 1024 * 1024
export default function TrackerImport({ open, people, leaders, busy, onClose, onSave }) {
  const file = useRef(null)
  const [got, setGot] = useState(null)   // parseFile + the file's name
  const [ans, setAns] = useState({})
  const [saved, setSaved] = useState(null)
  const [was, setWas] = useState(open)
  if (was !== open) { setWas(open); if (open) { setGot(null); setAns({}); setSaved(null) } }
  const view = useMemo(() => (got?.kind && !got.error ? previewImport(got, people, ans, (leaders || []).map(l => l.name)) : null), [got, people, leaders, ans])
  const pick = async e => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setAns({}); setSaved(null)
    if (f.size > MAX) { setGot({ error: 'That file is over 5 MB. Export it again as a CSV.', rows: [] }); return }
    setGot({ ...parseFile(await f.text()), file: f.name, asOf: f.lastModified ? new Date(f.lastModified).toLocaleDateString('en-CA') : null })
  }
  const items = view ? [...view.fresh, ...view.changed] : []
  const nameOf = id => people.find(p => p.id === id)?.name
  const save = async () => { if (await onSave(got.kind, items)) { setSaved({ fresh: view.fresh.length, changed: view.changed.length }); setGot(null) } }
  const group = (title, tone, list, sub) => list.length > 0 && (
    <section className="t23-sec" data-import-group={title}><h3>{title} <Chip tone={tone}>{list.length}</Chip></h3>
      <ul className="t23-imp">{list.map(x => <li key={x.i}><span className="tp-grow"><b>{x.name || x.row.name}</b><small>{sub ? sub(x) : x.words.join(' · ')}</small></span></li>)}</ul></section>)
  return (
    <Drawer open={open} onClose={onClose} title="Update from a file" sub={got?.kind ? `${KINDS[got.kind]} · ${got.rows.length} people` : 'Nothing saves until you check it'}
      footer={view ? <><button type="button" className="tp-primary fx-accent" disabled={!items.length || view.ask.length > 0 || busy} onClick={save} data-import-save>{items.length ? `Save ${items.length} ${items.length === 1 ? 'person' : 'people'}` : 'Nothing new to save'}</button>
        {view.ask.length > 0 && <span className="t23-ask">Answer {view.ask.length} first</span>}</> : null}>
      <div className="t23-p" data-tracker-import>
        <input ref={file} type="file" accept=".csv,text/csv,.txt" className="t23-file" aria-label="CSV file" onChange={pick} />
        {saved && <p className="t23-saved" role="status"><CircleCheck size={18} aria-hidden="true" />Saved. {saved.fresh} new, {saved.changed} changed.</p>}
        {!view && <button type="button" className="t23-drop" onClick={() => file.current?.click()}><Upload size={20} aria-hidden="true" /><b>Pick a CSV</b><small>Eterna’s Contracting Status or Agent 360 export, or the Onboarding sheet</small></button>}
        {got?.error && <p className="t23-err" role="alert">{got.error}</p>}
        {!view && <p className="t23-src">Only names, NPN, carriers, states, close rate and dates are read. Commissions, balances, clients and writing numbers are never saved.</p>}
        {view && <>
          {view.ask.length > 0 && <section className="t23-sec" data-import-group="ask"><h3>Couldn’t match <Chip tone="warn">{view.ask.length}</Chip></h3>
            <ul className="t23-imp">{view.ask.map(x => <li key={x.i} className="is-ask"><span className="tp-grow"><b>{x.row.name}</b><small>{x.twice ? 'In the file more than once' : `Is this ${x.options.map(nameOf).join(' or ')}?`}</small></span>
              <Select label={`Who is ${x.row.name}?`} placeholder="Who is this?" value="" search={false} onChange={a => setAns(o => ({ ...o, [x.i]: a }))}
                options={[...x.options.map(id => ({ value: id, label: nameOf(id) })), { value: 'new', label: 'Someone new' }, { value: 'skip', label: 'Skip them' }]} /></li>)}</ul></section>}
          {group('New', 'blue', view.fresh)}
          {group('Changed', 'teal', view.changed)}
          {(view.same.length > 0 || view.skipped.length > 0) && <p className="t23-src">{[view.same.length && `${view.same.length} already up to date`, view.skipped.length && `${view.skipped.length} skipped`].filter(Boolean).join(' · ')}</p>}
          {got.ignored?.length > 0 && <p className="t23-src">Not read: {got.ignored.join(', ')}</p>}
          <button type="button" className="fx-pillbtn t23-clear" onClick={() => file.current?.click()}>Pick another file</button>
        </>}
      </div>
    </Drawer>
  )
}
