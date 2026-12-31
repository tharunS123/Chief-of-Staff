import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface CanvasErrorBoundaryProps {
  children: React.ReactNode;
  fallbackHeader?: React.ReactNode;
}

interface CanvasErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class CanvasErrorBoundary extends React.Component<
  CanvasErrorBoundaryProps,
  CanvasErrorBoundaryState
> {
  constructor(props: CanvasErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): CanvasErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'WebGL scene encountered an unexpected rendering error.',
    };
  }

  override componentDidCatch(error: Error): void {
    // Keep error contained to the 3D canvas boundary without crashing the HUD.
    console.error('[MissionControl 3D Boundary]', error);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="relative flex h-full w-full items-center justify-center bg-gradient-to-b from-[#1e293b] via-[#3a261c] to-[#5e341c] p-8"
        >
          {this.props.fallbackHeader}
          <div className="max-w-md rounded-2xl border border-amber-400/30 bg-[#121822]/90 p-6 text-center shadow-glass backdrop-blur-md">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-100">
              3D Colony View Unavailable
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {this.state.errorMessage} The Mission Control ledger and task inspector remain fully interactive on the right.
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-orange-500 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-orange-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry 3D View
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export function WebGLContextLostOverlay({ onReload }: { onReload: () => void }) {
  return (
    <div
      role="alert"
      className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#1e293b] via-[#4a2e1c] to-[#7c4322] p-8"
    >
      <div className="max-w-md rounded-2xl border border-amber-400/30 bg-[#121822]/92 p-6 text-center shadow-glass backdrop-blur-md">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="text-base font-semibold text-slate-100">
          WebGL Context Lost
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-300">
          Your browser reclaimed the graphics context. You can continue inspecting tasks and reports in the sidebar or reload the 3D scene.
        </p>
        <button
          type="button"
          onClick={onReload}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-orange-500 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-orange-400"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restore 3D Scene
        </button>
      </div>
    </div>
  );
}
