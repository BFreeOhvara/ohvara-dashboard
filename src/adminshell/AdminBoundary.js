import { Component, createElement as h } from 'react'
import { reloadFresh } from '../lib/chunkReload.js'
import { onBoundaryCatch, crashRef } from '../lib/crashGuard.js'

// P855 — a page of the admin shell that throws while rendering shows this panel, never a white screen. Two ways out:
// Reload, and Go to Overview (P919: the classic admin pages are gone). Plain createElement (no JSX) so a node test
// can render the panel. The classes are the global crash-card ones in index.css (the same look as the other portals').
export const OVERVIEW_HREF = '/admin'

// P1127: only for an error that came back after a quiet retry; it says what to do and gives a short reference.
export function AdminCrash({ error } = {}) {
  return h('div', { className: 'ov-crash', role: 'alert' },
    h('div', { className: 'ov-card ov-crash-card' },
      h('h2', { className: 'ov-crash-title' }, 'This page ran into a problem.'),
      h('p', { className: 'ov-crash-text' }, 'We tried it again and it still didn’t load. Reload, or go back to Overview. Nothing you saved is lost.'),
      h('div', { className: 'ov-crash-actions' },
        h('button', { type: 'button', className: 'ov-primary', onClick: reloadFresh }, 'Reload'),
        h('a', { className: 'ov-ghost', href: OVERVIEW_HREF }, 'Go to Overview')),
      error ? h('p', { className: 'ov-crash-ref' }, `Reference: ${crashRef(error)}`) : null))
}

// resetKey: a new address clears a stuck error, so the tabs keep working after one page crashed.
// P1001 — shown instead of the panel while the page reloads onto the newest build.
export function AdminUpdating() {
  return h('div', { className: 'ov-crash', role: 'status', 'aria-live': 'polite' },
    h('p', { className: 'ov-crash-text' }, 'Updating to the latest version…'))
}

export class AdminBoundary extends Component {
  state = { error: null, checking: false, retrying: false }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('unknown'), checking: true }
  }

  componentDidCatch(error, info) {
    console.error(`[admin shell crash] ${window.location.pathname}: ${error?.message || error}`)
    // P1127: one quiet retry first (a page caught mid-load); an error that comes straight back is real. Then, as before,
    // a tab opened before a deploy (a gone chunk, or the site already on a newer build) reloads once per build (P861,
    // P1001), and otherwise the panel shows.
    onBoundaryCatch(this, this.state.error, info, 'admin page')
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null, checking: false, retrying: false })
  }

  componentWillUnmount() { clearTimeout(this._retryTimer) }

  render() {
    if (!this.state.error) return this.props.children
    if (this.state.retrying) return null
    return this.state.checking ? h(AdminUpdating) : h(AdminCrash, { error: this.state.error })
  }
}
