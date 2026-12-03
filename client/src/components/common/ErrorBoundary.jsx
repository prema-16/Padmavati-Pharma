import { Component } from "react";
import { FaExclamationTriangle } from "react-icons/fa";
import PlatformLogo from "../brand/PlatformLogo";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error("App Error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-8 shadow-sm text-center">
            <div className="flex justify-center mb-5">
              <PlatformLogo size="sm" />
            </div>
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-red-50 border border-red-100 flex items-center justify-center">
              <FaExclamationTriangle className="text-2xl text-red-500" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 mb-2">Something went wrong</h2>
            <p className="text-slate-500 text-sm mb-4">
              {this.state.error?.message || "An unexpected interface error occurred."}
            </p>
            {this.state.error?.stack && (
              <pre className="bg-slate-50 border border-slate-200 text-slate-700 text-xs rounded-xl p-4 text-left overflow-auto max-h-40 mb-5">
                {this.state.error.stack}
              </pre>
            )}
            <button
              onClick={() => window.location.reload()}
              className="btn-primary mx-auto"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
