import { Component, type ReactNode } from "react";
import { PageHeading } from "./PageHeading";

/** Shows a way back instead of a blank page. `main.tsx` has React report the error as well. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override render() {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <main>
        <PageHeading>Something went wrong</PageHeading>
        <p className="lead">Your family’s place is still there. Your link still works.</p>
        <button type="button" onClick={() => window.location.reload()}>
          Try again
        </button>
      </main>
    );
  }
}
