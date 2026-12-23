import { useEffect, useRef } from 'react';
import { engine } from '../engine/StudioEngine';

export function InputThumbnail({ inputId }: { inputId: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = 320;
    canvas.height = 180;
    let raf = 0;
    let last = 0;
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
      if (ts - last < 150) return;
      last = ts;
      engine.renderThumbnail(canvas, inputId);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [inputId]);

  return <canvas ref={ref} className="thumb-canvas" aria-hidden="true" />;
}
