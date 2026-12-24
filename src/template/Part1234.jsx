import { Component } from 'react'
import { PageError } from '../components/shared/PageError'
import { logCrash } from '../lib/crashGuard.js'

// P1234 — one part of a person's page. If it fails, only this part says so: the rest of the page, the open person and the
// tab stay where they are (the page's own ErrorBoundary would start the whole page over). The content is a function, so
// what it works out fails in here too. of = the person: fresh data clears the error by itself.
const Draw = ({ children }) => children()
export class Part extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error: error || new Error('unknown') } }
  componentDidCatch(error, info) {
    console.error(`[Part] ${this.props.name}: ${error?.message || error}`)
    logCrash(error, info, `part “${this.props.name}”`)
  }
  componentDidUpdate(prev) { if (this.state.error && prev.of !== this.props.of) this.setState({ error: null }) }
  render() {
    if (!this.state.error) return <Draw>{this.props.children}</Draw>
    const again = () => this.setState({ error: null })
    return this.props.failed ? this.props.failed(again) : <div data-part-failed={this.props.name}><PageError part sub="Everything else here still works." onRetry={again} /></div>
  }
}
