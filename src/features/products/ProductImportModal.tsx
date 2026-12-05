import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAction } from '@/hooks/useAction';
import { supabase } from '@/lib/supabase';
import { downloadProductTemplate, parseProductRows, readProductFile, type ParseResult } from './productImport';

export function ProductImportModal({ storeId, existingSkus, defaultThreshold = 5, open, onClose, onDone }: { storeId: string; existingSkus: string[]; defaultThreshold?: number; open: boolean; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);

  const onFile = async (f: File | undefined) => {
    setReadError(null); setResult(null);
    if (!f) return;
    try {
      const rows = await readProductFile(f);
      setResult(parseProductRows(rows, new Set(existingSkus.map((s) => s.toLowerCase())), defaultThreshold));
    } catch {
      setReadError('Không đọc được file. Hãy dùng file Excel .xlsx (có thể tải file mẫu).');
    }
  };

  const save = async () => {
    if (!result?.products.length) return;
    setBusy(true);
    const r = await run(async () => {
      const { error } = await supabase.from('products').insert(result.products.map((p) => ({ ...p, store_id: storeId, is_active: true })));
      if (error) throw error;
    }, `Đã thêm ${result.products.length} sản phẩm`);
    setBusy(false);
    if (r.ok) { setResult(null); onDone(); }
  };

  return (
    <Modal open={open} title="Nhập sản phẩm từ Excel" onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Đóng</Button>
        <Button loading={busy} disabled={!result?.products.length} onClick={() => void save()}>Thêm {result?.products.length ?? 0} sản phẩm</Button>
      </>}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Cột bắt buộc: SKU, Tên sản phẩm, Giá bán (VND). Cột tùy chọn: Nhóm, Ngưỡng cảnh báo tồn. Tồn kho bắt đầu từ 0; hãy tạo phiếu nhập hàng để có tồn và giá vốn.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => void downloadProductTemplate()}><Download className="h-4 w-4" />Tải file mẫu</Button>
          <Button size="sm" onClick={() => input.current?.click()}><Upload className="h-4 w-4" />Chọn file Excel</Button>
          <input ref={input} type="file" accept=".xlsx" className="hidden" aria-label="Chọn file Excel" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        {readError && <p role="alert" className="text-red-600">{readError}</p>}
        {result && (
          <div className="space-y-2">
            <p className="font-semibold text-emerald-700">{result.products.length} sản phẩm hợp lệ</p>
            {result.errors.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-900">
                <p className="font-semibold">{result.errors.length} dòng bị bỏ qua:</p>
                <ul className="max-h-32 list-disc overflow-auto pl-5">{result.errors.map((e) => <li key={e}>{e}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
