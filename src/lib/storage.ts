import { api } from './api';

export const PRODUCT_BUCKET = 'product-images';
export const AVATAR_BUCKET = 'avatars';

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** Giới hạn của máy chủ: ảnh lưu trong Cloudflare D1, mỗi ảnh tối đa ~1,9 MB. */
export const MAX_IMAGE_BYTES = 1_900_000;

export function validateImage(file: File, maxBytes = MAX_IMAGE_BYTES): string | null {
  if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.';
  if (file.size > maxBytes) return `Ảnh quá lớn (tối đa ${(maxBytes / 1_000_000).toFixed(1).replace('.', ',')}MB).`;
  return null;
}

/**
 * Ảnh chụp từ điện thoại thường 3–8MB. Ảnh quá lớn được thu nhỏ (cạnh dài ≤ 1600px) và nén lại thành JPEG
 * trước khi tải lên. Ảnh đã nhỏ hơn giới hạn được giữ nguyên. Nếu trình duyệt không hỗ trợ thu nhỏ hoặc
 * không nén đủ nhỏ, trả lại file gốc để validateImage báo lỗi rõ ràng.
 */
export async function prepareImage(file: File, maxBytes = MAX_IMAGE_BYTES): Promise<File> {
  if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type) || file.size <= maxBytes) return file;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
  try {
    const bitmap = await createImageBitmap(file);
    for (const maxSide of [1600, 1200, 900]) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#ffffff'; // PNG trong suốt -> nền trắng khi đổi sang JPEG
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= maxBytes) {
          bitmap.close();
          return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
        }
      }
    }
    bitmap.close();
  } catch { /* dùng file gốc */ }
  return file;
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Tên file an toàn: không dùng tên gốc của người dùng (tránh ký tự lạ / path traversal). */
export const safeFileName = (file: File): string => `${crypto.randomUUID()}.${EXT[file.type] ?? 'bin'}`;

/** Tải ảnh lên kho ảnh riêng tư; máy chủ tự đặt tên file và kiểm tra định dạng thật của ảnh. */
export async function uploadImage(bucket: string, folder: string, file: File, maxBytes?: number): Promise<string> {
  const problem = validateImage(file, maxBytes);
  if (problem) throw new Error(problem);
  const form = new FormData();
  form.set('scope', folder);
  form.set('file', file, safeFileName(file));
  const res = await api<{ path: string }>('POST', `/files/${bucket}`, form);
  return res.path;
}

export async function removeImage(bucket: string, path: string | null): Promise<void> {
  if (!path) return;
  try { await api('DELETE', `/files/${bucket}/${path}`); } catch { /* ảnh không còn hoặc không có quyền xóa: bỏ qua */ }
}

/** Ảnh được phục vụ qua API cùng nguồn, cookie phiên đăng nhập xác thực quyền xem. */
export function imageUrl(bucket: string, path: string | null | undefined): string | null {
  return path ? `/api/files/${bucket}/${path}` : null;
}

export async function signedUrl(bucket: string, path: string): Promise<string | null> {
  return imageUrl(bucket, path);
}
