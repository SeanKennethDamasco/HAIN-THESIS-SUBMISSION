import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  /** Short name shown in the fallback, e.g. "Active Users Trend". */
  label: string;
  /** "section" fills a page area; "card" fits inside a dashboard grid cell. */
  variant?: "section" | "card";
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Contains a render crash to the part of the page that failed, so one broken
 * view or dashboard card shows a retry panel instead of blanking the whole app.
 */
class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary] ${this.props.label} failed to render:`, error, info.componentStack);
  }

  private reset = () => this.setState({ error: null });

  render() {
    if (!this.state.error) return this.props.children;

    const isCard = this.props.variant === "card";
    return (
      <div
        role="alert"
        className={
          isCard
            ? "flex min-h-[160px] flex-col items-center justify-center rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm"
            : "m-6 flex flex-col items-center justify-center rounded-xl border border-red-200 bg-white p-10 text-center shadow-sm"
        }
      >
        <span className="material-icons text-3xl text-red-500" aria-hidden="true">
          error_outline
        </span>
        <p className="mt-2 text-sm font-semibold text-red-700">{this.props.label} is unavailable</p>
        <p className="mt-1 text-xs text-slate-500">
          Something went wrong while displaying this {isCard ? "panel" : "page"}. The rest of the dashboard still works.
        </p>
        <button
          type="button"
          onClick={this.reset}
          className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-green-900"
        >
          Try again
        </button>
      </div>
    );
  }
}

export default ErrorBoundary;
