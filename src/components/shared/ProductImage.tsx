import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import clsx from 'clsx';
import { useSignedUrl } from '@/hooks/useSignedUrl';
import { PRODUCT_BUCKET } from '@/lib/storage';

/** Ảnh sản phẩm; nếu ảnh không tải được (chưa chuyển từ hệ thống cũ, đã xóa) thì hiện biểu tượng thay thế. */
export function ProductImage({ path, name, className }: { path: string | null | undefined; name: string; className?: string }) {
  const url = useSignedUrl(PRODUCT_BUCKET, path);
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  return (
    <div className={clsx('flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-stone-100 text-stone-500', className ?? 'h-10 w-10')}>
      {url && !broken ? <img src={url} alt={name} loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" /> : <Package className="h-1/2 w-1/2" aria-hidden />}
    </div>
  );
}
