import { useEffect, useState } from 'react';
import { getToken } from './api';

/**
 * The photo route needs the bearer token, which an <img src> cannot send. Fetch
 * the bytes once and hand back a temporary object URL.
 */
export function useMyPhoto(version = 0): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    const token = getToken();
    if (!token) return;
    fetch('/api/users/me/photo', { headers: { authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (!res.ok) return null;
        const blob = await res.blob();
        if (!blob.type.startsWith('image/')) return null;
        return blob;
      })
      .then((blob) => {
        if (cancelled) return;
        if (!blob) return setUrl(null);
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [version]);

  return url;
}
