import { supabase } from './supabase';

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // khớp file_size_limit của bucket Supabase (2MB)

export function validateImage(file: File, maxBytes = MAX_IMAGE_BYTES): string | null {
  if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.';
  if (file.size > maxBytes) return `Ảnh quá lớn (tối đa ${Math.round(maxBytes / 1024 / 1024)}MB).`;
  return null;
}

/**
 * Ảnh chụp từ điện thoại thường 3–8MB nhưng bucket chỉ nhận tối đa 2MB. Ảnh quá lớn được thu nhỏ (cạnh dài ≤ 1600px)
 * và nén lại thành JPEG trước khi tải lên. Ảnh đã nhỏ hơn giới hạn được giữ nguyên. Nếu trình duyệt không hỗ trợ
 * thu nhỏ hoặc không nén đủ nhỏ, trả lại file gốc để validateImage báo lỗi rõ ràng.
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

export async function uploadImage(bucket: string, folder: string, file: File, maxBytes?: number): Promise<string> {
  const problem = validateImage(file, maxBytes);
  if (problem) throw new Error(problem);
  const path = `${folder}/${safeFileName(file)}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

export async function removeImage(bucket: string, path: string | null): Promise<void> {
  if (!path) return;
  await supabase.storage.from(bucket).remove([path]);
}

const cache = new Map<string, { url: string; expires: number }>();

export async function signedUrl(bucket: string, path: string): Promise<string | null> {
  const key = `${bucket}/${path}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  if (error || !data) return null;
  cache.set(key, { url: data.signedUrl, expires: Date.now() + 55 * 60 * 1000 });
  return data.signedUrl;
}
