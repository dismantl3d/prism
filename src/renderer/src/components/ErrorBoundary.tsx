import { Component, type ReactNode } from 'react'

/** Keeps a crash inside one Prism page from blanking the whole window: tabs, address bar and dock stay up. */
export class PageErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { error?: Error }> {
  state: { error?: Error } = {}

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidUpdate(prev: { resetKey: string }): void {
    // Navigating away clears the error.
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: undefined })
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="page page-crash" role="alert">
        <h1>This page hit a problem</h1>
        <p className="muted">The rest of Prism is fine. Try the page again, or go back to New Tab.</p>
        <pre className="details">{this.state.error.message}</pre>
        <div className="row">
          <button className="primary" onClick={() => this.setState({ error: undefined })}>
            Try again
          </button>
          <button className="ghost" onClick={async () => window.prism.tabs.navigate((await window.prism.tabs.state()).activeId, 'prism://home')}>
            New Tab
          </button>
        </div>
      </div>
    )
  }
}
