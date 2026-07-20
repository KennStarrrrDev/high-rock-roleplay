import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Nothing fancy here — just make sure it's visible in the browser
    // console for debugging. Swap this for real error reporting
    // (Sentry, etc.) if/when that's wired up.
    console.error('Unhandled error caught by ErrorBoundary:', error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.error) {
      return (
        <div className="relative flex min-h-screen-safe items-center justify-center overflow-hidden bg-forest-900 px-5">
          <div className="absolute inset-0 bg-gradient-to-b from-forest-900 via-forest-800 to-forest-900" />
          <div className="absolute left-1/2 top-1/2 h-[400px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500/10 blur-[120px]" />

          <div className="relative z-10 w-full max-w-sm text-center">
            <div className="mb-6 flex flex-col items-center">
              <div className="mb-4 inline-flex rounded-2xl bg-rose-500/10 p-4 ring-1 ring-rose-500/20">
                <AlertTriangle size={36} className="text-rose-400" />
              </div>
              <h1 className="text-2xl font-bold text-white">Something went wrong</h1>
              <p className="mt-2 text-sm text-slate-400">
                An unexpected error occurred. Reloading the page usually fixes it — if it keeps
                happening, please let us know in Discord.
              </p>
            </div>

            <button
              onClick={this.handleReload}
              className="flex w-full items-center justify-center gap-3 rounded-lg bg-sky-500 px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-sky-400 hover:shadow-lg hover:shadow-sky-500/25"
            >
              <RotateCcw size={18} />
              Reload page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
