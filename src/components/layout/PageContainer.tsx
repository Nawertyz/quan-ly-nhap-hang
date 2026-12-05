import type { ReactNode } from 'react';

export function PageContainer({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">{children}</div>;
}
