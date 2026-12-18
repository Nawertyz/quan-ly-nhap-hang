import { useRef, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Camera, LogOut } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { Logo } from '@/components/shared/Brand';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input, NumberInput, Select } from '@/components/ui/Input';
import { Badge } from '@/components/ui/StatusBadge';
import { useAuth } from '@/features/auth/AuthProvider';
import { useStore } from '@/features/auth/StoreProvider';
import { changePassword, resetAvatar, updateAvatar, updateDisplayName } from '@/features/auth/auth.service';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { useSignedUrl } from '@/hooks/useSignedUrl';
import { AVATAR_BUCKET, prepareImage, validateImage } from '@/lib/storage';
import { displayNameSchema, passwordSchema, storeSettingsSchema, type DisplayNameValues, type PasswordFormValues, type StoreSettingsValues } from '@/schemas';
import { addMember, listMembers, removeMember, resetMemberPassword, updateStoreSettings } from './settings.service';
import { buildWorkbook, downloadWorkbook } from '@/features/reports/excel';
import { buildReport } from '@/features/reports/buildReport';
import { fetchPeriodData } from '@/features/reports/reports.service';
import { listCustomers } from '@/features/customers/customers.service';
import { todayStore } from '@/lib/date';
import { ROLE_LABEL, type Role } from '@/types';

function ProfileCard() {
  const { user } = useAuth();
  const { profile, refresh } = useStore();
  const run = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const url = useSignedUrl(AVATAR_BUCKET, profile?.avatar_url);
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, formState: { errors } } = useForm<DisplayNameValues>({ resolver: zodResolver(displayNameSchema), defaultValues: { display_name: profile?.display_name ?? '' } });
  const [fileError, setFileError] = useState<string | null>(null);

  const saveName = handleSubmit(async (v) => {
    if (!user) return;
    setBusy(true);
    const r = await run(() => updateDisplayName(user.id, v.display_name), 'Đã đổi tên hiển thị');
    setBusy(false);
    if (r.ok) await refresh();
  });
  const resetToDefaultAvatar = async () => {
    if (!user) return;
    const r = await run(() => resetAvatar(user.id, profile?.avatar_url ?? null), 'Đã dùng lại logo Naw Store');
    if (r.ok) await refresh();
  };
  const pick = async (picked: File | undefined) => {
    if (!picked || !user) return;
    const file = await prepareImage(picked);
    const problem = validateImage(file);
    setFileError(problem);
    if (problem) return;
    const r = await run(() => updateAvatar(user.id, file, profile?.avatar_url ?? null), 'Đã cập nhật ảnh đại diện');
    if (r.ok) await refresh();
  };
  return (
    <Card title="Hồ sơ tài khoản">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-2">
          {url ? <img src={url} alt="Ảnh đại diện" className="h-24 w-24 rounded-full object-cover" /> : <Logo className="h-24 w-24" />}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Chọn ảnh đại diện" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}><Camera className="h-4 w-4" />Đổi ảnh</Button>
          {profile?.avatar_url && <button type="button" className="text-xs text-stone-500 underline" onClick={() => void resetToDefaultAvatar()}>Dùng logo mặc định</button>}
          {fileError && <p className="text-xs text-red-600" role="alert">{fileError}</p>}
        </div>
        <form onSubmit={(e) => void saveName(e)} className="min-w-0 flex-1 space-y-3" noValidate>
          <Input label="Email đăng nhập" value={user?.email ?? ''} disabled readOnly />
          <Input label="Tên hiển thị" {...register('display_name')} error={errors.display_name?.message} />
          <Button type="submit" size="sm" loading={busy}>Lưu tên</Button>
        </form>
      </div>
    </Card>
  );
}

function PasswordCard() {
  const { user } = useAuth();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<PasswordFormValues>({ resolver: zodResolver(passwordSchema) });
  const submit = handleSubmit(async (v) => {
    if (!user?.email) return;
    setBusy(true);
    const r = await run(() => changePassword(user.email as string, v.current, v.next), 'Đã đổi mật khẩu');
    setBusy(false);
    if (r.ok) reset();
  });
  return (
    <Card title="Đổi mật khẩu">
      <form onSubmit={(e) => void submit(e)} className="space-y-3" noValidate>
        <Input label="Mật khẩu hiện tại" type="password" autoComplete="current-password" {...register('current')} error={errors.current?.message} />
        <Input label="Mật khẩu mới" type="password" autoComplete="new-password" hint="Tối thiểu 8 ký tự, gồm chữ và số" {...register('next')} error={errors.next?.message} />
        <Input label="Nhập lại mật khẩu mới" type="password" autoComplete="new-password" {...register('confirm')} error={errors.confirm?.message} />
        <Button type="submit" size="sm" loading={busy}>Đổi mật khẩu</Button>
      </form>
    </Card>
  );
}

function StoreCard() {
  const { store, isOwner, refresh } = useStore();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const { register, control, handleSubmit, formState: { errors } } = useForm<StoreSettingsValues>({
    resolver: zodResolver(storeSettingsSchema),
    defaultValues: { name: store.name, default_low_stock_threshold: store.default_low_stock_threshold, allow_oversell: store.allow_oversell, allow_delete_imports: store.allow_delete_imports },
  });
  const submit = handleSubmit(async (v) => {
    setBusy(true);
    const r = await run(() => updateStoreSettings(store.id, v), 'Đã lưu cài đặt cửa hàng');
    setBusy(false);
    if (r.ok) await refresh();
  });
  return (
    <Card title="Cửa hàng" action={store.is_demo ? <Badge tone="orange">Dữ liệu DEMO</Badge> : undefined}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3" noValidate>
        <Input label="Tên cửa hàng" disabled={!isOwner} {...register('name')} error={errors.name?.message} />
        <Controller control={control} name="default_low_stock_threshold" render={({ field }) => (
          <NumberInput label="Ngưỡng cảnh báo tồn kho mặc định" step="1" min={0} disabled={!isOwner} value={field.value} onChange={field.onChange} error={errors.default_low_stock_threshold?.message} />
        )} />
        <Input label="Phương pháp tính giá vốn" value="Bình quân gia quyền theo lô nhập" disabled readOnly hint="Giá vốn mỗi lô giữ theo tỷ giá riêng; giá vốn sản phẩm là bình quân gia quyền." />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5 rounded border-stone-300 text-brand-600" disabled={!isOwner} {...register('allow_oversell')} />
          Cho phép giao hàng vượt tồn kho
        </label>
        <div className="rounded-xl border border-stone-200 p-3">
          <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="h-5 w-5 rounded border-stone-300 text-brand-600" disabled={!isOwner} {...register('allow_delete_imports')} />
            Cho phép xóa đơn nhập
          </label>
          <p className="text-xs text-stone-500">
            Khi bật, chủ cửa hàng thấy nút “Xóa đơn” trong trang chi tiết đơn nhập. Xóa đơn đã nhập kho sẽ trừ lại tồn kho và tính lại giá vốn;
            nếu hàng đã bán bớt thì hệ thống từ chối. Nội dung đơn bị xóa vẫn được lưu trong nhật ký thao tác. Nên để tắt khi không cần.
          </p>
        </div>
        {isOwner ? <Button type="submit" size="sm" loading={busy}>Lưu cài đặt</Button> : <p className="text-xs text-stone-500">Chỉ chủ cửa hàng (owner) được đổi cài đặt cửa hàng.</p>}
      </form>
    </Card>
  );
}

function MembersCard() {
  const { store, role, isOwner } = useStore();
  const { user } = useAuth();
  const run = useAction();
  const res = useResource(() => listMembers(store.id), [store.id], false);
  const [email, setEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>('staff');
  const [initialPassword, setInitialPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const add = async () => {
    if (!email.trim()) return;
    setBusy(true);
    const r = await run(() => addMember(store.id, email, newRole, { password: initialPassword, displayName }), 'Đã thêm thành viên');
    setBusy(false);
    if (r.ok) { setEmail(''); setInitialPassword(''); setDisplayName(''); res.reload(); }
  };
  const remove = async (userId: string) => {
    setRemoving(userId);
    const r = await run(() => removeMember(store.id, userId), 'Đã gỡ thành viên');
    setRemoving(null);
    if (r.ok) res.reload();
  };

  const doReset = async (userId: string) => {
    if (!resetPassword) return;
    setBusy(true);
    const r = await run(() => resetMemberPassword(store.id, userId, resetPassword), 'Đã đặt lại mật khẩu. Thành viên dùng mật khẩu mới để đăng nhập.');
    setBusy(false);
    if (r.ok) { setResetFor(null); setResetPassword(''); }
  };

  return (
    <Card title="Thành viên & quyền" padded={false}>
      <ul className="divide-y divide-stone-100">
        {(res.data ?? []).map((m) => (
          <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span className="truncate">{m.display_name}</span>
            <span className="flex items-center gap-2">
              <Badge tone={m.role === 'owner' ? 'purple' : 'gray'}>{ROLE_LABEL[m.role]}</Badge>
              {isOwner && m.user_id !== user?.id && m.role !== 'owner' && <Button variant="ghost" size="sm" onClick={() => { setResetFor(resetFor === m.user_id ? null : m.user_id); setResetPassword(''); }} aria-label={`Đặt lại mật khẩu cho ${m.display_name}`}>Đặt lại MK</Button>}
              {isOwner && m.user_id !== user?.id && <Button variant="ghost" size="sm" loading={removing === m.user_id} onClick={() => void remove(m.user_id)} aria-label={`Gỡ ${m.display_name}`}>Gỡ</Button>}
            </span>
            {resetFor === m.user_id && (
              <div className="mt-2 flex w-full items-end gap-2">
                <Input label="Mật khẩu mới cho thành viên" type="password" autoComplete="new-password" value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} hint="Tối thiểu 8 ký tự, có chữ và số." />
                <Button size="sm" loading={busy} disabled={!resetPassword} onClick={() => void doReset(m.user_id)}>Lưu</Button>
              </div>
            )}
          </li>
        ))}
        {res.loading && !res.data && <li className="px-4 py-3 text-sm text-stone-500">Đang tải…</li>}
        {res.error && <li className="px-4 py-3 text-sm text-red-600">{res.error}</li>}
      </ul>
      {isOwner && (
        <div className="space-y-2 border-t border-stone-200 px-4 py-3">
          <p className="text-sm font-semibold">Thêm thành viên</p>
          <p className="text-xs text-stone-500">Nhập email của người cần cấp quyền. Nếu email chưa có tài khoản, nhập thêm tên và mật khẩu ban đầu để tạo tài khoản; người đó tự đổi mật khẩu sau khi đăng nhập.</p>
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input label="Tên hiển thị (khi tạo tài khoản mới)" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          <Input label="Mật khẩu ban đầu (khi tạo tài khoản mới)" type="password" autoComplete="new-password" value={initialPassword} onChange={(e) => setInitialPassword(e.target.value)} hint="Bỏ trống nếu email đã có tài khoản." />
          <Select label="Quyền" value={newRole} onChange={(e) => setNewRole(e.target.value as Role)}>
            <option value="staff">Nhân viên (xem và nhập liệu)</option>
            <option value="viewer">Chỉ xem</option>
            <option value="owner">Chủ cửa hàng</option>
          </Select>
          <Button size="sm" loading={busy} disabled={!email.trim()} onClick={() => void add()}>Thêm</Button>
        </div>
      )}
      <p className="border-t border-stone-200 px-4 py-3 text-xs text-stone-500">Bạn đang có quyền: <b>{ROLE_LABEL[role]}</b>. Không ai tự nâng quyền cho mình được.</p>
    </Card>
  );
}

function BackupCard() {
  const { store } = useStore();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const exportAll = async () => {
    setBusy(true);
    await run(async () => {
      const range = { from: '2000-01-01', to: '2100-12-31' };
      const [data, customers] = await Promise.all([fetchPeriodData(store.id, range), listCustomers(store.id)]);
      const wb = await buildWorkbook({ data, report: buildReport(data, range), range: { from: '2000-01-01', to: todayStore() }, storeName: store.name, customers, full: true });
      await downloadWorkbook(wb, `sao-luu-naw-store-${todayStore()}.xlsx`);
    }, 'Đã xuất toàn bộ dữ liệu ra Excel');
    setBusy(false);
  };
  return (
    <Card title="Xuất toàn bộ dữ liệu ra Excel" className="lg:col-span-2">
      <p className="mb-3 text-sm text-stone-700">Một file .xlsx gồm: Tổng quan, Đơn bán, Chi tiết hàng bán, Đơn nhập, Tồn kho, Công nợ, Chi phí khác, Khách hàng. Nên xuất định kỳ để lưu ngoài hệ thống.</p>
      <Button variant="secondary" size="sm" loading={busy} onClick={() => void exportAll()}>Xuất toàn bộ (Excel)</Button>
    </Card>
  );
}

export default function SettingsPage() {
  const { signOut } = useAuth();
  return (
    <PageContainer>
      <PageHeader title="Cài đặt" subtitle="Hồ sơ, bảo mật, cửa hàng và hướng dẫn sao lưu." />
      <div className="grid gap-4 lg:grid-cols-2">
        <ProfileCard />
        <PasswordCard />
        <StoreCard />
        <MembersCard />
        <BackupCard />
        <div className="lg:col-span-2"><Button variant="secondary" onClick={() => void signOut()}><LogOut className="h-4 w-4" />Đăng xuất</Button></div>
      </div>
    </PageContainer>
  );
}
