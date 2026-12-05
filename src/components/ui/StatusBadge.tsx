import clsx from 'clsx';
import type { DeliveryStatus, ImportStatus, PaymentStatus } from '@/types';
import { DELIVERY_STATUS_LABEL, IMPORT_STATUS_LABEL, PAYMENT_STATUS_LABEL } from '@/types';

type Tone = 'green' | 'orange' | 'red' | 'purple' | 'gray' | 'blue';
const TONE: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  orange: 'bg-amber-50 text-amber-700 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  purple: 'bg-brand-100 text-brand-700 ring-brand-200',
  gray: 'bg-slate-100 text-slate-600 ring-slate-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
};

export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={clsx('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', TONE[tone])}>{children}</span>;
}

export function DeliveryBadge({ status }: { status: DeliveryStatus }) {
  const tone: Tone = status === 'delivered' ? 'green' : status === 'cancelled' ? 'red' : 'orange';
  return <Badge tone={tone}>{DELIVERY_STATUS_LABEL[status]}</Badge>;
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const tone: Tone = status === 'paid' ? 'green' : status === 'overpaid' ? 'blue' : status === 'partial' ? 'orange' : 'gray';
  return <Badge tone={tone}>{PAYMENT_STATUS_LABEL[status]}</Badge>;
}

export function ImportBadge({ status }: { status: ImportStatus }) {
  const tone: Tone = status === 'received' ? 'green' : status === 'cancelled' ? 'red' : status === 'shipping' ? 'blue' : 'purple';
  return <Badge tone={tone}>{IMPORT_STATUS_LABEL[status]}</Badge>;
}
