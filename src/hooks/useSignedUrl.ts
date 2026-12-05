import { useEffect, useState } from 'react';
import { signedUrl } from '@/lib/storage';

export function useSignedUrl(bucket: string, path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (path) void signedUrl(bucket, path).then((u) => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [bucket, path]);
  return url;
}
