import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { MobileNavigation } from './MobileNavigation';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

export function AppLayout() {
  return (
    <div className="min-h-dvh bg-brand-50">
      <Sidebar />
      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-64">
        <Header />
        <main className="min-w-0 flex-1 pb-24 lg:pb-8">
          <ErrorBoundary>
            <Suspense fallback={<LoadingState />}><Outlet /></Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <MobileNavigation />
    </div>
  );
}
