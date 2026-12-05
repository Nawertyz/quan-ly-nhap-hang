import clsx from 'clsx';

/** Ảnh logo GỐC của Naw Store (không chỉnh sửa/tạo lại); chỉ cắt khung tròn bằng CSS. */
export const LOGO_SRC = '/assets/naw-store-logo-256.png';
/** Ảnh nền/banner GỐC của Naw Store. */
export const BANNER_SRC = '/assets/naw-store-banner.jpg';

export function Logo({ className }: { className?: string }) {
  return <img src={LOGO_SRC} alt="Naw Store" width={1254} height={1254} className={clsx('rounded-full object-cover', className ?? 'h-10 w-10')} />;
}

export function Banner({ className }: { className?: string }) {
  return (
    <img
      src={BANNER_SRC}
      alt="Naw Store – 033.789.3954 – instagram naw.store – Hà Nội"
      width={1280}
      height={476}
      className={clsx('w-full object-cover', className)}
    />
  );
}
