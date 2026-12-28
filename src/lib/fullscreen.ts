/** Returns true when this element is the current fullscreen element. */
export function isElementFullscreen(el: Element | null): boolean {
  return Boolean(el && typeof document !== 'undefined' && document.fullscreenElement === el);
}

/**
 * Enters or exits fullscreen for an element. Returns false when the browser blocks the request,
 * so the caller can show a clear message instead of failing without feedback.
 */
export async function toggleElementFullscreen(el: HTMLElement | null): Promise<boolean> {
  if (!el || typeof document === 'undefined' || typeof el.requestFullscreen !== 'function') return false;
  try {
    if (document.fullscreenElement === el) {
      await document.exitFullscreen();
      return true;
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    await el.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

/** Enters or exits fullscreen inside a pop-out window document. */
export async function toggleWindowFullscreen(win: Window): Promise<boolean> {
  try {
    const root = win.document.documentElement;
    if (typeof root.requestFullscreen !== 'function') return false;
    if (win.document.fullscreenElement) {
      await win.document.exitFullscreen();
      return true;
    }
    await root.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

/** Wires a pop-out window's Fullscreen button and keeps its label in sync with fullscreen state. */
export function wireWindowFullscreenButton(win: Window, button: HTMLElement | null, onBlocked?: () => void): void {
  if (!button) return;
  button.addEventListener('click', async () => {
    const ok = await toggleWindowFullscreen(win);
    if (!ok) onBlocked?.();
  });
  win.document.addEventListener('fullscreenchange', () => {
    button.textContent = win.document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
  });
}
