import { useEffect } from 'react';
import { useStore } from './state/store';

export function MediaRestorer() {
  const project = useStore((state) => state.project);
  const assetKey = project.inputs.map((input) => `${input.id}:${input.assetId ?? ''}`).join('|');
  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      const { attachMediaById } = await import('./lib/media');
      for (const input of project.inputs) {
        if (!input.assetId || cancelled) continue;
        await attachMediaById(input).catch(() => undefined);
        if (cancelled) return;
      }
    };
    void restore();
    return () => { cancelled = true; };
  }, [project.id, assetKey]);
  return null;
}
