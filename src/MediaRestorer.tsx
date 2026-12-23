import { useEffect } from 'react';
import { useStore } from './state/store';

export function MediaRestorer() {
  const project = useStore((state) => state.project);
  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      const { attachMediaById } = await import('./lib/media');
      for (const input of project.inputs) {
        if (!input.assetId || cancelled) continue;
        await attachMediaById(input).catch(() => undefined);
      }
    };
    void restore();
    return () => { cancelled = true; };
  }, [project.id]);
  return null;
}
