import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useStore } from '@/features/auth/StoreProvider';
import { useAction } from '@/hooks/useAction';
import { categoryNameSchema } from '@/schemas';
import { addCategory, deleteCategory, renameCategory } from './categories.service';
import type { ProductCategory } from '@/types';

interface Props {
  open: boolean;
  categories: ProductCategory[];
  /** Số sản phẩm đang dùng mỗi loại, khóa theo tên viết thường */
  counts: Map<string, number>;
  onClose: () => void;
  onChanged: () => void;
}

/** Chủ cửa hàng (owner) thêm / đổi tên / xóa loại sản phẩm. */
export function CategoryManager({ open, categories, counts, onClose, onChanged }: Props) {
  const { store } = useStore();
  const run = useAction();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [deleting, setDeleting] = useState<ProductCategory | null>(null);

  const validate = (v: string, selfId?: string): string | null => {
    const parsed = categoryNameSchema.safeParse(v);
    if (!parsed.success) return parsed.error.issues[0].message;
    if (categories.some((c) => c.id !== selfId && c.name.trim().toLowerCase() === parsed.data.toLowerCase())) return 'Loại này đã có';
    return null;
  };

  const add = async () => {
    const problem = validate(name);
    setError(problem);
    if (problem) return;
    setBusy(true);
    const r = await run(() => addCategory(store.id, name), 'Đã thêm loại sản phẩm');
    setBusy(false);
    if (r.ok) { setName(''); onChanged(); }
  };

  const saveEdit = async (c: ProductCategory) => {
    const problem = validate(editName, c.id);
    setError(problem);
    if (problem) return;
    if (editName.trim() === c.name) { setEditId(null); return; }
    setBusy(true);
    const r = await run(() => renameCategory(c.id, editName), 'Đã đổi tên loại');
    setBusy(false);
    if (r.ok) { setEditId(null); onChanged(); }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    const r = await run(() => deleteCategory(deleting.id), 'Đã xóa loại sản phẩm');
    setBusy(false);
    if (r.ok) { setDeleting(null); onChanged(); }
  };

  const deletingCount = deleting ? counts.get(deleting.name.trim().toLowerCase()) ?? 0 : 0;

  return (
    <>
      <Modal open={open} title="Quản lý loại sản phẩm" onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Đóng</Button>}>
        <form className="flex items-start gap-2" noValidate onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void add(); }}>
          <Input wrapperClassName="flex-1" aria-label="Tên loại mới" placeholder="VD: Xe ô tô, Xe máy, Hoa…" value={name}
            onChange={(e) => { setName(e.target.value); setError(null); }} error={editId ? undefined : error ?? undefined} />
          <Button type="submit" loading={busy && !editId && !deleting}><Plus className="h-4 w-4" />Thêm</Button>
        </form>

        <ul className="mt-4 divide-y divide-brand-100 rounded-xl border border-brand-100">
          {categories.length === 0 && <li className="p-4 text-center text-sm text-slate-500">Chưa có loại nào. Hãy thêm loại đầu tiên ở trên.</li>}
          {categories.map((c) => {
            const used = counts.get(c.name.trim().toLowerCase()) ?? 0;
            return (
              <li key={c.id} className="flex items-center gap-2 p-2.5">
                {editId === c.id ? (
                  <>
                    <Input wrapperClassName="flex-1" aria-label={`Tên mới của ${c.name}`} autoFocus value={editName}
                      onChange={(e) => { setEditName(e.target.value); setError(null); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveEdit(c); } if (e.key === 'Escape') { e.stopPropagation(); setEditId(null); setError(null); } }}
                      error={error ?? undefined} />
                    <Button size="sm" variant="ghost" aria-label="Lưu tên" loading={busy} onClick={() => void saveEdit(c)}><Check className="h-4 w-4" /></Button>
                    <Button size="sm" variant="ghost" aria-label="Hủy sửa" onClick={() => { setEditId(null); setError(null); }}><X className="h-4 w-4" /></Button>
                  </>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-500">{used ? `${used} sản phẩm` : 'Chưa có sản phẩm'}</p>
                    </div>
                    <Button size="sm" variant="ghost" aria-label={`Đổi tên ${c.name}`} onClick={() => { setEditId(c.id); setEditName(c.name); setError(null); }}><Pencil className="h-4 w-4" /></Button>
                    <Button size="sm" variant="ghost" aria-label={`Xóa ${c.name}`} onClick={() => setDeleting(c)}><Trash2 className="h-4 w-4" /></Button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-slate-500">Đổi tên một loại sẽ cập nhật luôn các sản phẩm đang thuộc loại đó.</p>
      </Modal>

      <ConfirmDialog open={!!deleting} title="Xóa loại sản phẩm?" danger confirmLabel="Xóa loại" loading={busy} onConfirm={() => void confirmDelete()} onCancel={() => setDeleting(null)}>
        Loại <strong>{deleting?.name}</strong> sẽ bị xóa.{' '}
        {deletingCount > 0 ? `${deletingCount} sản phẩm đang thuộc loại này sẽ chuyển về "chưa phân loại" (sản phẩm không bị xóa).` : 'Chưa có sản phẩm nào thuộc loại này.'}
      </ConfirmDialog>
    </>
  );
}
