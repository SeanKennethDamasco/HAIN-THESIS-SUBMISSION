import React from "react";

/**
 * Catches render errors in its children so they never show as an error
 * screen. By default the broken part simply disappears (fallback = null);
 * with `retryAfterMs` it quietly tries again (up to `maxRetries` times in
 * `retryWindowMs`), then stays on the fallback.
 *
 *   <SafeBoundary name="Ino"><InoMascot … /></SafeBoundary>
 *
 * Errors are logged with console.log (not console.error) so they don't pop
 * up on screen, but still show in the Metro terminal for debugging.
 */
type Props = {
  name: string;
  children: React.ReactNode;
  /** What to show after an error (default: nothing). Can be a render fn with a retry callback. */
  fallback?: React.ReactNode | ((retry: () => void) => React.ReactNode);
  retryAfterMs?: number;
  maxRetries?: number;
  retryWindowMs?: number;
};

type State = { error: boolean; attempt: number };

export default class SafeBoundary extends React.Component<Props, State> {
  state: State = { error: false, attempt: 0 };
  private retries: number[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(): Partial<State> {
    return { error: true };
  }

  componentDidCatch(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`[SafeBoundary:${this.props.name}] hidden error:`, message);

    const { retryAfterMs, maxRetries = 2, retryWindowMs = 30000 } = this.props;
    if (retryAfterMs == null) return;
    const now = Date.now();
    this.retries = this.retries.filter((t) => now - t < retryWindowMs);
    if (this.retries.length >= maxRetries) return; // keeps failing: stay on the fallback
    this.retries.push(now);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(this.retry, retryAfterMs);
  }

  componentWillUnmount() {
    if (this.timer) clearTimeout(this.timer);
  }

  retry = () => {
    // A new key remounts the children from scratch.
    this.setState((s) => ({ error: false, attempt: s.attempt + 1 }));
  };

  render() {
    if (this.state.error) {
      const { fallback = null } = this.props;
      return typeof fallback === "function" ? fallback(this.retry) : fallback;
    }
    return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
  }
}
