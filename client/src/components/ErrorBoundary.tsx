import { Component, type ReactNode } from 'react';
import { Button } from './ui';

/** A fault in one page must not take the menu, or the rest of the app, with it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="sheet mx-auto mt-10 max-w-xl p-8 text-center" role="alert">
        <h1 className="text-2xl font-semibold">This page had a problem</h1>
        <p className="mt-2 text-muted">Your saved work is safe. Reload the page, or choose another one from the menu.</p>
        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
        </div>
      </div>
    );
  }
}
