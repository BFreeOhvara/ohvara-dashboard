import { Component } from 'react'
import { AlertTriangle } from 'lucide-react'
import { reloadFresh } from '../../lib/chunkReload'
import { onBoundaryCatch, crashRef } from '../../lib/crashGuard'
import { Loader } from './Loader'

// Prompt 746 — a page that throws while rendering used to unmount the whole
// React tree (no boundary anywhere): a completely blank screen. Two of these
// now exist: one outermost in App.jsx (so even a layout crash shows
// something) and one around the routed content inside DashboardLayout (so the
// sidebar and header stay and the agent can click elsewhere).

// P1127: only for an error that came back after a quiet retry; it says what to do and gives a short reference.
export function CrashCard({ error }) {
  return (
    <div className="ov-crash" role="alert">
      <div className="ov-card ov-crash-card">
        <div className="ov-crash-icon" aria-hidden="true"><AlertTriangle size={22} strokeWidth={2} /></div>
        <h2 className="ov-crash-title">This page ran into a problem.</h2>
        <p className="ov-crash-text">We tried it again and it still didn’t load. Reload, or go to your Overview. Nothing you saved is lost. If it keeps happening, tell us in Help what you clicked.</p>
        <div className="ov-crash-actions">
          <button type="button" className="ov-primary" onClick={reloadFresh}>Reload</button>
          {/* "/" is RoleRedirect: it lands each role on its own Overview. */}
          <a className="ov-ghost" href="/">Go to Overview</a>
        </div>
        {error && <p className="ov-crash-ref">Reference: {crashRef(error)}</p>}
      </div>
    </div>
  )
}

// P1001 — shown instead of the crash card while the page reloads onto the newest build.
function Updating() {
  return (
    <div className="ov-crash" role="status" aria-live="polite">
      <p className="ov-crash-text">Updating to the latest version…</p>
    </div>
  )
}

export class ErrorBoundary extends Component {
  // checking: a crash is being matched against the live build before anything shows. retrying (P1127): the quiet
  // first retry; nothing alarming is shown while it runs.
  state = { error: null, checking: false, retrying: false }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('unknown'), checking: true }
  }

  componentDidCatch(error, info) {
    console.error(`[ErrorBoundary] ${window.location.pathname}: ${error?.message || error}`)
    // P1127: retry once quietly (a page caught mid-load usually renders fine a moment later); only an error that comes
    // straight back is real: then P1001's newest-build check (a gone chunk or a newer build reloads), then the card.
    onBoundaryCatch(this, this.state.error, info, 'page')
  }

  componentDidUpdate(prev) {
    // A new route clears a stuck error so the agent can click elsewhere.
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null, checking: false, retrying: false })
  }

  componentWillUnmount() { clearTimeout(this._retryTimer) }

  render() {
    if (!this.state.error) return this.props.children
    if (this.state.retrying) return <Loader />
    return this.state.checking ? <Updating /> : <CrashCard error={this.state.error} />
  }
}
