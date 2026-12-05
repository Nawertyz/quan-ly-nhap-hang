import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'
import { MoneyInput } from '@/components/ui/Input'
import { DataTable } from '@/components/ui/DataTable'
import { Modal } from '@/components/ui/Modal'
import { DeliveryBadge } from '@/components/ui/StatusBadge'

const authState = { user: null as null | { id: string }, loading: false, sessionExpired: false }
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ ...authState, signOut: async () => undefined }) }))
vi.mock('@/features/auth/StoreProvider', () => ({ StoreProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

import { ProtectedRoute } from '@/features/auth/ProtectedRoute'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<p>Trang đăng nhập</p>} />
        <Route element={<ProtectedRoute />}><Route path="/orders" element={<p>Dữ liệu đơn hàng</p>} /></Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('đăng nhập bắt buộc', () => {
  it('16. người chưa đăng nhập bị chuyển về trang đăng nhập, không thấy trang quản lý', () => {
    authState.user = null
    renderAt('/orders')
    expect(screen.getByText('Trang đăng nhập')).toBeInTheDocument()
    expect(screen.queryByText('Dữ liệu đơn hàng')).not.toBeInTheDocument()
  })
  it('đã đăng nhập thì vào được trang', () => {
    authState.user = { id: 'u1' }
    renderAt('/orders')
    expect(screen.getByText('Dữ liệu đơn hàng')).toBeInTheDocument()
  })
})

describe('ô nhập tiền', () => {
  it('hiển thị phân tách hàng nghìn và trả về số nguyên; để trống = null', async () => {
    const seen: Array<number | null> = []
    function Harness() {
      const [v, setV] = useState<number | null>(null)
      return <MoneyInput label="Phí" value={v} onChange={(n) => { seen.push(n); setV(n) }} />
    }
    render(<Harness />)
    const input = screen.getByLabelText('Phí') as HTMLInputElement
    await userEvent.type(input, '1250000')
    expect(input.value).toBe('1.250.000')
    expect(seen.at(-1)).toBe(1250000)
    await userEvent.clear(input)
    expect(seen.at(-1)).toBeNull()
  })
})

describe('bảng dữ liệu', () => {
  const columns = [{ key: 'n', header: 'Tên', cell: (r: { id: string; n: string }) => r.n }]
  it('hiển thị trạng thái trống', () => {
    render(<DataTable columns={columns} rows={[]} rowKey={(r) => r.id} emptyTitle="Chưa có dữ liệu mẫu" />)
    expect(screen.getByText('Chưa có dữ liệu mẫu')).toBeInTheDocument()
  })
  it('phân trang', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ id: String(i), n: `Dòng ${i + 1}` }))
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} pageSize={10} />)
    expect(screen.getByText('Dòng 1')).toBeInTheDocument()
    expect(screen.queryByText('Dòng 11')).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Trang sau'))
    expect(screen.getByText('Dòng 11')).toBeInTheDocument()
  })
  it('hiển thị lỗi và nút thử lại', async () => {
    const retry = vi.fn()
    render(<DataTable columns={columns} rows={undefined} rowKey={(r) => r.id} error="Không kết nối được máy chủ" onRetry={retry} />)
    await userEvent.click(screen.getByText('Thử lại'))
    expect(retry).toHaveBeenCalled()
  })
})

describe('modal và nhãn trạng thái', () => {
  it('đóng bằng phím Escape', async () => {
    const onClose = vi.fn()
    render(<Modal open title="Hộp thoại" onClose={onClose}><button>OK</button></Modal>)
    expect(screen.getByRole('dialog', { name: 'Hộp thoại' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })
  it('các trạng thái đơn có nhãn tiếng Việt', () => {
    render(<><DeliveryBadge status="pending" /><DeliveryBadge status="delivered" /><DeliveryBadge status="cancelled" /></>)
    expect(screen.getByText('Đã tạo')).toBeInTheDocument()
    expect(screen.getByText('Thành công')).toBeInTheDocument()
    expect(screen.getByText('Đã hủy')).toBeInTheDocument()
  })
})
