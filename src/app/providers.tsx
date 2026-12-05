import type { ReactNode } from 'react'
import { ToastProvider } from '@/components/ui/Toast'
import { SyncProvider } from '@/hooks/useSync'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <SyncProvider>
          <AuthProvider>{children}</AuthProvider>
        </SyncProvider>
      </ToastProvider>
    </ErrorBoundary>
  )
}
