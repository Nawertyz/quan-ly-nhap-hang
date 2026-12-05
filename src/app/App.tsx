import { RouterProvider } from 'react-router-dom'
import { Providers } from './providers'
import { router } from './router'
import { isSupabaseConfigured } from '@/lib/supabase'
import { Logo } from '@/components/shared/Brand'

function SetupNotice() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-brand-50 px-6 text-center">
      <Logo className="h-24 w-24" />
      <h1 className="text-lg font-bold">Chưa cấu hình Supabase</h1>
      <p className="max-w-md text-sm text-slate-600">
        Tạo file <code className="rounded bg-white px-1">.env</code> từ <code className="rounded bg-white px-1">.env.example</code> và điền
        <code className="mx-1 rounded bg-white px-1">VITE_SUPABASE_URL</code>,
        <code className="mx-1 rounded bg-white px-1">VITE_SUPABASE_ANON_KEY</code>, rồi khởi động lại. Xem README để biết các bước.
      </p>
    </div>
  )
}

export function App() {
  if (!isSupabaseConfigured) return <SetupNotice />
  return (
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  )
}
