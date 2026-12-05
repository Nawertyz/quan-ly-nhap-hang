import { useEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { ProductImage } from './ProductImage';
import { Button } from '@/components/ui/Button';
import { prepareImage, validateImage } from '@/lib/storage';

interface Props { currentPath?: string | null; name: string; file: File | null; onFile: (f: File | null) => void }

export function ImageField({ currentPath, name, file, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div>
      <span className="label">Ảnh sản phẩm</span>
      <div className="flex items-center gap-3">
        {preview ? <img src={preview} alt="Ảnh xem trước" className="h-20 w-20 rounded-xl object-cover" /> : <ProductImage path={currentPath} name={name} className="h-20 w-20" />}
        <div>
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label="Chọn ảnh sản phẩm"
            onChange={(e) => {
              const picked = e.target.files?.[0] ?? null;
              e.target.value = '';
              if (!picked) return;
              void (async () => {
                const f = await prepareImage(picked);
                const problem = validateImage(f);
                setError(problem);
                if (!problem) onFile(f);
              })();
            }}
          />
          <Button variant="secondary" size="sm" onClick={() => input.current?.click()}><ImagePlus className="h-4 w-4" />{currentPath || file ? 'Đổi ảnh' : 'Tải ảnh lên'}</Button>
          <p className="mt-1 text-xs text-slate-500">JPG, PNG hoặc WebP, ảnh lớn sẽ tự được thu nhỏ.</p>
          {error && <p className="mt-1 text-xs text-red-600" role="alert">{error}</p>}
        </div>
      </div>
    </div>
  );
}
