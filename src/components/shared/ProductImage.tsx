import { Package } from 'lucide-react';
import clsx from 'clsx';
import { useSignedUrl } from '@/hooks/useSignedUrl';
import { PRODUCT_BUCKET } from '@/lib/supabase';

export function ProductImage({ path, name, className }: { path: string | null | undefined; name: string; className?: string }) {
  const url = useSignedUrl(PRODUCT_BUCKET, path);
  return (
    <div className={clsx('flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-100 text-brand-400', className ?? 'h-10 w-10')}>
      {url ? <img src={url} alt={name} loading="lazy" className="h-full w-full object-cover" /> : <Package className="h-1/2 w-1/2" aria-hidden />}
    </div>
  );
}
