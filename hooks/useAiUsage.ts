import { useCallback, useEffect, useState } from 'react';
import { AiUsageStatus, fetchAiUsage } from '../services/aiClient';

export function useAiUsage(enabled: boolean) {
  const [usage, setUsage] = useState<AiUsageStatus | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const next = await fetchAiUsage();
      setUsage(next);
    } catch {
      // Usage endpoint is unavailable in pure `vite dev` without wrangler proxy.
    }
  }, [enabled]);

  useEffect(() => {
    let cancelled = false;
    if (!enabled) return;
    fetchAiUsage()
      .then((next) => {
        if (!cancelled) setUsage(next);
      })
      .catch(() => {
        // Silently ignore when running without the /api proxy.
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { usage, setUsage, refresh };
}
