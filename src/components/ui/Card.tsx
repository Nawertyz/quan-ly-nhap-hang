import type { ReactNode } from 'react';
import clsx from 'clsx';

export function Card({ title, action, children, className, padded = true }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={clsx('card', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-2 border-b border-brand-100 px-4 py-3">
          {title && <h2 className="text-sm font-bold text-slate-800">{title}</h2>}
          {action}
        </header>
      )}
      <div className={clsx(padded && 'p-4')}>{children}</div>
    </section>
  );
}

type Tone = 'default' | 'green' | 'orange' | 'red' | 'purple';
const VALUE: Record<Tone, string> = { default: 'text-slate-900', green: 'text-emerald-600', orange: 'text-amber-600', red: 'text-red-600', purple: 'text-brand-700' };

export function StatCard({ label, value, hint, tone = 'default', icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; icon?: ReactNode }) {
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        {icon && <span className="text-brand-400" aria-hidden>{icon}</span>}
      </div>
      <p className={clsx('mt-1 break-words text-lg font-bold tabular-nums sm:text-xl', VALUE[tone])}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
