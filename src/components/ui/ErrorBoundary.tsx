import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './Button';

interface State { error: Error | null }

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('UI error:', error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 px-4 text-center" role="alert">
        <h1 className="text-lg font-bold">Có lỗi xảy ra</h1>
        <p className="text-sm text-slate-600">Trang gặp sự cố không mong muốn. Dữ liệu đã lưu không bị ảnh hưởng.</p>
        <Button onClick={() => { this.setState({ error: null }); window.location.reload(); }}>Tải lại trang</Button>
      </div>
    );
  }
}
