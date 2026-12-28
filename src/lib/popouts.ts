import { engine } from '../engine/StudioEngine';
import { useStudio } from '../state/store';
import { wireWindowFullscreenButton } from './fullscreen';
import { output2FromValue, output2Options, output2Value, resolveOutput2 } from './outputs';

let multiviewWindow: Window | null = null;
let multiviewGeneration = 0;
let output2Window: Window | null = null;
let output2Generation = 0;
let output2Signature = '';

const POPUP_CSS = `
html,body{margin:0;width:100%;height:100%;background:#030507;color:#eef2f4;overflow:hidden;font-family:"Inter",system-ui,"Segoe UI",sans-serif}
body{display:flex;flex-direction:column}
.bar{display:flex;align-items:center;gap:10px;flex:none;height:38px;padding:0 12px;border-bottom:1px solid rgba(255,255,255,.09);background:#080d13;font-family:ui-monospace,"JetBrains Mono",monospace;font-size:10px;letter-spacing:.1em;color:#a8b4c0;white-space:nowrap}
.bar strong{color:#c8f560;letter-spacing:.14em}
.bar .meta{margin-left:auto;color:#778592}
.bar select{height:26px;margin-left:auto;padding:0 22px 0 8px;border:1px solid rgba(255,255,255,.14);border-radius:6px;background:#0d141c;color:#eef2f4;font-family:inherit;font-size:11px;letter-spacing:0;max-width:260px;cursor:pointer}
.bar .note{color:#778592;font-size:9.5px}
.bar .fs{height:26px;padding:0 9px;border:1px solid rgba(255,255,255,.14);border-radius:6px;background:#0d141c;color:#eef2f4;font-family:inherit;font-size:11px;letter-spacing:0;cursor:pointer;white-space:nowrap}
.bar .fs:hover{background:#16212d;border-color:rgba(255,255,255,.26)}
.stage{display:flex;flex:1;min-height:0;align-items:center;justify-content:center;padding:10px;background:radial-gradient(ellipse at center,#0c1219,#030507 72%)}
canvas{display:block;width:min(100%,calc((100vh - 58px) * 16 / 9));height:auto;aspect-ratio:16/9;border-radius:6px;background:#000;box-shadow:0 20px 60px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.07)}
`;

interface PopupParts {
  win: Window;
  canvas: HTMLCanvasElement;
}

function openPopupWindow(opts: {
  name: string;
  features: string;
  title: string;
  bar: string;
  canvasId: string;
  canvasLabel: string;
  canvasAttrs?: string;
  blockedMessage: string;
  failureMessage: string;
}): PopupParts | null {
  const store = useStudio.getState();
  let win: Window | null = null;
  try {
    win = window.open('', opts.name, opts.features);
  } catch {
    win = null;
  }
  if (!win) {
    store.pushToast(opts.blockedMessage, 'warn');
    return null;
  }
  win.document.open();
  win.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${opts.title}</title><style>${POPUP_CSS}</style></head><body>` +
      `<div class="bar">${opts.bar}</div><div class="stage">` +
      `<canvas id="${opts.canvasId}"${opts.canvasAttrs ? ` ${opts.canvasAttrs}` : ''} aria-label="${opts.canvasLabel}"></canvas>` +
      '</div></body></html>',
  );
  win.document.close();
  const canvas = win.document.getElementById(opts.canvasId) as HTMLCanvasElement | null;
  if (!canvas) {
    win.close();
    store.pushToast(opts.failureMessage, 'error');
    return null;
  }
  return { win, canvas };
}

function wirePopupFullscreen(win: Window, button: HTMLElement | null): void {
  wireWindowFullscreenButton(win, button, () => useStudio.getState().pushToast('Fullscreen was blocked by the browser.', 'warn'));
}

/** Opens the live multiview grid in a separate browser window. */
export function popOutMultiview(): void {
  if (multiviewWindow && !multiviewWindow.closed) {
    multiviewWindow.focus();
    return;
  }
  const parts = openPopupWindow({
    name: 'lumacast-multiview',
    features: 'popup=yes,width=1280,height=720',
    title: 'LumaCast Multiview',
    bar: '<strong>LUMACAST · MULTIVIEW</strong><span class="meta" id="lumacast-mv-page">Multiview</span><button type="button" class="fs" id="lumacast-mv-fs">Fullscreen</button>',
    canvasId: 'lumacast-multiview',
    canvasLabel: 'Multiview grid',
    canvasAttrs: 'width="1600" height="900"',
    blockedMessage: 'The browser blocked the multiview window. Allow pop-ups for this site, then try again.',
    failureMessage: 'Could not build the multiview window.',
  });
  if (!parts) return;
  const { win, canvas } = parts;
  const pageLabel = win.document.getElementById('lumacast-mv-page');
  wirePopupFullscreen(win, win.document.getElementById('lumacast-mv-fs'));

  multiviewWindow = win;
  const generation = ++multiviewGeneration;
  let page = 0;
  let lastDraw = 0;
  let lastAdvance = performance.now();
  let raf = 0;
  const loop = (ts: number) => {
    if (generation !== multiviewGeneration || win.closed) return;
    raf = requestAnimationFrame(loop);
    if (ts - lastDraw < 180) return;
    lastDraw = ts;
    const result = engine.renderMultiview(canvas, page);
    if (result.page !== page) page = result.page;
    if (pageLabel) {
      const count = useStudio.getState().project.inputs.length;
      pageLabel.textContent = result.pages > 1 ? `Page ${result.page + 1} / ${result.pages}` : `${count} inputs`;
    }
    if (result.pages > 1 && ts - lastAdvance > 9000) {
      lastAdvance = ts;
      page = (result.page + 1) % result.pages;
    }
  };
  raf = requestAnimationFrame(loop);
  win.addEventListener('beforeunload', () => {
    if (generation === multiviewGeneration) cancelAnimationFrame(raf);
    if (multiviewWindow === win) multiviewWindow = null;
  });
  win.focus();
  useStudio.getState().pushToast('Multiview window opened.', 'success');
}

/** Opens the extra Output 2 window with a source selector. */
export function openOutput2Window(): void {
  if (output2Window && !output2Window.closed) {
    output2Window.focus();
    return;
  }
  const parts = openPopupWindow({
    name: 'lumacast-output-2',
    features: 'popup=yes,width=960,height=540',
    title: 'LumaCast Output 2',
    bar: '<strong>LUMACAST · OUTPUT 2</strong><span class="note">Visual only</span><select id="lumacast-out2-source" aria-label="Output 2 source"></select><button type="button" class="fs" id="lumacast-out2-fs">Fullscreen</button>',
    canvasId: 'lumacast-out2',
    canvasLabel: 'Output 2 picture',
    blockedMessage: 'The browser blocked the Output 2 window. Allow pop-ups for this site, then try again.',
    failureMessage: 'Could not build the Output 2 window.',
  });
  if (!parts) return;
  const { win, canvas } = parts;
  wirePopupFullscreen(win, win.document.getElementById('lumacast-out2-fs'));
  const select = win.document.getElementById('lumacast-out2-source') as HTMLSelectElement | null;
  if (!select) {
    win.close();
    useStudio.getState().pushToast('Could not build the Output 2 window.', 'error');
    return;
  }

  output2Window = win;
  const generation = ++output2Generation;
  output2Signature = '';
  const syncSelect = () => {
    const state = useStudio.getState();
    const options = output2Options(state.project.inputs);
    const signature = options.map((option) => `${option.value}|${option.label}`).join('\n');
    if (signature !== output2Signature) {
      output2Signature = signature;
      select.innerHTML = '';
      for (const option of options) {
        const el = win.document.createElement('option');
        el.value = option.value;
        el.textContent = option.label;
        select.appendChild(el);
      }
    }
    const value = output2Value(resolveOutput2(state.project.settings, state.project.inputs));
    if (select.value !== value) select.value = value;
  };
  syncSelect();
  select.addEventListener('change', () => {
    useStudio.getState().setSettings({ output2: output2FromValue(select.value) });
  });

  let lastDraw = 0;
  let raf = 0;
  const loop = (ts: number) => {
    if (generation !== output2Generation || win.closed) return;
    raf = requestAnimationFrame(loop);
    if (ts - lastDraw < 33) return;
    lastDraw = ts;
    syncSelect();
    const state = useStudio.getState();
    engine.renderOutputFrame(canvas, resolveOutput2(state.project.settings, state.project.inputs));
  };
  raf = requestAnimationFrame(loop);
  win.addEventListener('beforeunload', () => {
    if (generation === output2Generation) cancelAnimationFrame(raf);
    if (output2Window === win) output2Window = null;
  });
  win.focus();
  useStudio.getState().pushToast('Output 2 window opened (visual only). Choose its source in the window.', 'success');
}
