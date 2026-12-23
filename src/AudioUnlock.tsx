import { useEffect } from 'react';
import { audioEngine } from '../audio/AudioEngine';

export function AudioUnlock() {
  useEffect(() => {
    const unlock = () => {
      try { audioEngine.ensure(); } catch { /* audio unavailable */ }
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);
  return null;
}
