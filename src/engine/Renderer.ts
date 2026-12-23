import type { ChromaSettings, DemoKind, InputDef, LayerDef, Project, ReplayClip, TitleData, TransitionType } from '../types';
import { coverCrop, easeInOut, hexToRgb, smoothstep } from '../lib/utils';
import { getDemoImage } from '../lib/idb';
import { getMedia } from '../lib/media';

interface Rect { x: number; y: number; width: number; height: number }

const SANS = 'Inter Variable, Inter, system-ui, sans-serif';
const MONO = 'JetBrains Mono Variable, JetBrains Mono, monospace';

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

function fillRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string): void {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function vignette(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const gradient = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
}

function drawCover(ctx: CanvasRenderingContext2D, source: CanvasImageSource, sw: number, sh: number, w: number, h: number, zoom = 1, offsetX = 0, offsetY = 0): void {
  const crop = coverCrop(sw, sh, w, h);
  const width = crop.width * zoom;
  const height = crop.height * zoom;
  const x = offsetX + (w - width) / 2;
  const y = offsetY + (h - height) / 2;
  ctx.drawImage(source, x, y, width, height);
}

export function drawDemoFeed(ctx: CanvasRenderingContext2D, kind: DemoKind, w: number, h: number, time: number, label?: string, offsetX = 0, offsetY = 0): void {
  ctx.save();
  ctx.translate(offsetX, offsetY);
  drawDemoFeedAt(ctx, kind, w, h, time, label);
  ctx.restore();
}

function drawDemoFeedAt(ctx: CanvasRenderingContext2D, kind: DemoKind, w: number, h: number, time: number, label?: string): void {
  if (kind === 'wide' || kind === 'skyline' || kind === 'guest' || kind === 'virtual') {
    const image = getDemoImage(kind);
    if (image) {
      const zoom = 1.035 + 0.025 * Math.sin(time * 0.08);
      drawCover(ctx, image, image.naturalWidth, image.naturalHeight, w, h, zoom);
      if (kind === 'skyline') {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const sweep = ctx.createLinearGradient((time * 35) % w - w * 0.3, 0, (time * 35) % w + w * 0.3, h);
        sweep.addColorStop(0, 'rgba(70,180,255,0)');
        sweep.addColorStop(0.5, 'rgba(70,180,255,0.12)');
        sweep.addColorStop(1, 'rgba(70,180,255,0)');
        ctx.fillStyle = sweep;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      if (kind === 'guest') {
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.2);
        ctx.fillStyle = `rgba(255,255,255,${0.03 + pulse * 0.025})`;
        ctx.fillRect(0, 0, w, h);
      }
      vignette(ctx, w, h);
      return;
    }
  }

  if (kind === 'bars') {
    const bars = ['#d7d7d7', '#d7d700', '#00d7d7', '#00d700', '#d700d7', '#d70000', '#0000d7'];
    bars.forEach((color, index) => {
      ctx.fillStyle = color;
      ctx.fillRect((index * w) / bars.length, 0, w / bars.length + 1, h * 0.68);
    });
    const reverse = ['#0000d7', '#111111', '#d700d7', '#111111', '#00d7d7', '#111111', '#d7d7d7'];
    reverse.forEach((color, index) => {
      ctx.fillStyle = color;
      ctx.fillRect((index * w) / reverse.length, h * 0.68, w / reverse.length + 1, h * 0.1);
    });
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, h * 0.78, w, h * 0.22);
    ctx.fillStyle = '#fff';
    ctx.font = `600 ${Math.round(h * 0.035)}px ${MONO}`;
    ctx.fillText('LUMACAST  /  ALIGNMENT  /  75% BARS', w * 0.05, h * 0.88);
    ctx.fillStyle = '#778592';
    ctx.font = `500 ${Math.round(h * 0.02)}px ${MONO}`;
    ctx.fillText('1920 x 1080  •  30 FPS  •  REC.709', w * 0.05, h * 0.93);
    return;
  }

  if (kind === 'countdown') {
    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, '#070b12');
    gradient.addColorStop(1, '#122a34');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    const seconds = Math.max(0, 10 - Math.floor(time % 11));
    ctx.strokeStyle = 'rgba(200,245,96,0.28)';
    ctx.lineWidth = Math.max(2, w / 450);
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#c8f560';
    ctx.lineWidth = Math.max(4, w / 250);
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - (time % 1)));
    ctx.stroke();
    ctx.fillStyle = '#f2f5f7';
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(h * 0.25)}px ${SANS}`;
    ctx.fillText(String(seconds).padStart(2, '0'), w / 2, h * 0.56);
    ctx.fillStyle = '#a8b4c0';
    ctx.font = `600 ${Math.round(h * 0.028)}px ${MONO}`;
    ctx.fillText(label || 'STARTING SOON', w / 2, h * 0.76);
    ctx.textAlign = 'start';
    return;
  }

  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, '#10212b');
  gradient.addColorStop(1, '#17362d');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(200,245,96,0.12)';
  ctx.beginPath();
  ctx.arc(w * 0.75, h * 0.25, h * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#edf2f4';
  ctx.font = `600 ${Math.round(h * 0.05)}px ${SANS}`;
  ctx.fillText(label || 'LumaCast', w * 0.08, h * 0.82);
}

export function drawPlaceholder(ctx: CanvasRenderingContext2D, input: InputDef, w: number, h: number, time: number, offsetX = 0, offsetY = 0): void {
  ctx.save();
  ctx.translate(offsetX, offsetY);
  drawPlaceholderAt(ctx, input, w, h, time);
  ctx.restore();
}

function drawPlaceholderAt(ctx: CanvasRenderingContext2D, input: InputDef, w: number, h: number, time: number): void {
  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, '#0c1118');
  gradient.addColorStop(1, '#13222c');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  const grid = Math.max(40, Math.round(w / 24));
  for (let x = 0; x <= w; x += grid) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 0; y <= h; y += grid) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  const pulse = 0.5 + 0.5 * Math.sin(time * 1.8);
  ctx.fillStyle = `rgba(200,245,96,${0.4 + pulse * 0.3})`;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2 - h * 0.05, h * 0.035, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#eef2f4';
  ctx.textAlign = 'center';
  ctx.font = `600 ${Math.round(h * 0.04)}px ${SANS}`;
  ctx.fillText(input.name, w / 2, h / 2 + h * 0.07);
  ctx.fillStyle = '#778592';
  ctx.font = `500 ${Math.round(h * 0.02)}px ${MONO}`;
  const hint = input.type === 'camera' || input.type === 'screen' ? 'Grant permission or use a demo feed' : 'Drop media to add a source';
  ctx.fillText(hint, w / 2, h / 2 + h * 0.12);
  ctx.textAlign = 'start';
}

function applyChroma(source: HTMLCanvasElement, sourceCtx: CanvasRenderingContext2D, ctx: CanvasRenderingContext2D, rect: Rect, settings: ChromaSettings): void {
  if (!settings.enabled) {
    ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height);
    return;
  }
  const image = sourceCtx.getImageData(0, 0, source.width, source.height);
  const data = image.data;
  const [kr, kg, kb] = hexToRgb(settings.color);
  const tolerance = settings.tolerance * 255;
  const spill = settings.spill;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const dr = r - kr;
    const dg = g - kg;
    const db = b - kb;
    const distance = Math.sqrt(dr * dr + dg * dg + db * db);
    if (distance < tolerance * 1.75) {
      const alpha = Math.max(0, Math.min(1, (distance - tolerance * 0.45) / Math.max(1, tolerance * 1.3)));
      data[i + 3] = Math.round(255 * alpha);
    } else if (g > r * 1.2 && g > b * 1.2 && spill > 0) {
      data[i + 1] = Math.round(g - Math.min(g - Math.max(r, b), spill * 90));
    }
  }
  sourceCtx.putImageData(image, 0, 0);
  ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height);
}

function drawVirtualBackground(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, kind: ChromaSettings['virtualBackground'], time: number): void {
  if (kind === 'none') return;
  if (kind === 'sky') {
    const gradient = ctx.createLinearGradient(x, y, x, y + h);
    gradient.addColorStop(0, '#071527');
    gradient.addColorStop(1, '#1c5d79');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    for (let i = 0; i < 50; i++) {
      const sx = x + (i * 193.7) % w;
      const sy = y + (i * 83.3) % (h * 0.65);
      const r = 0.5 + ((i * 7) % 3);
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === 'studio') {
    const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
    gradient.addColorStop(0, '#182431');
    gradient.addColorStop(1, '#10151a');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(200,245,96,0.12)';
    ctx.fillRect(x, y + h * 0.75, w, h * 0.25);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.beginPath(); ctx.arc(x + w * 0.78, y + h * 0.3, h * 0.45, 0, Math.PI * 2); ctx.fill();
  } else {
    const hue = (time * 8) % 360;
    const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
    gradient.addColorStop(0, `hsl(${hue}, 45%, 18%)`);
    gradient.addColorStop(1, `hsl(${(hue + 80) % 360}, 50%, 12%)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, w, h);
  }
}

function drawTitle(ctx: CanvasRenderingContext2D, title: TitleData, w: number, h: number, time: number, offsetX = 0, offsetY = 0): void {
  ctx.save();
  ctx.translate(offsetX, offsetY);
  drawTitleAt(ctx, title, w, h, time);
  ctx.restore();
}

function drawTitleAt(ctx: CanvasRenderingContext2D, title: TitleData, w: number, h: number, time: number): void {
  const accent = title.accent;
  if (title.kind === 'lower') {
    const width = w * (title.style === 'minimal' ? 0.5 : 0.62);
    const x = w * 0.07;
    const y = h * 0.72;
    const boxH = h * (title.style === 'minimal' ? 0.12 : 0.17);
    if (title.style === 'glass') {
      ctx.fillStyle = 'rgba(10,16,22,0.66)';
      rr(ctx, x, y, width, boxH, 10); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1; ctx.stroke();
    } else {
      fillRoundRect(ctx, x, y, width, boxH, title.style === 'bold' ? 3 : 8, 'rgba(7,10,14,0.82)');
    }
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, Math.max(5, w * 0.006), boxH);
    const heading = title.heading || 'Your Name';
    const headingSize = Math.round(boxH * (heading.length > 20 ? 0.28 : 0.36));
    ctx.fillStyle = '#f5f7f8';
    ctx.font = `700 ${headingSize}px ${SANS}`;
    ctx.fillText(heading, x + width * 0.06, y + boxH * 0.46, width * 0.9);
    ctx.fillStyle = 'rgba(235,241,244,0.78)';
    ctx.font = `600 ${Math.round(boxH * 0.18)}px ${MONO}`;
    const sub = title.subheading || 'LIVE';
    ctx.fillText(sub, x + width * 0.06, y + boxH * 0.76, width * 0.9);
  } else if (title.kind === 'score') {
    const width = Math.min(w * 0.64, 720);
    const height = h * 0.12;
    const x = (w - width) / 2;
    const y = h * 0.06;
    fillRoundRect(ctx, x, y, width, height, 8, 'rgba(7,10,14,0.88)');
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, width, Math.max(3, height * 0.055));
    ctx.font = `700 ${Math.round(height * 0.3)}px ${SANS}`;
    ctx.fillStyle = '#f4f6f7';
    ctx.textAlign = 'center';
    const score = `${title.home}  ${title.homeScore}  —  ${title.awayScore}  ${title.away}`;
    ctx.fillText(score, w / 2, y + height * 0.62, width * 0.92);
    ctx.fillStyle = 'rgba(235,241,244,0.7)';
    ctx.font = `600 ${Math.round(height * 0.15)}px ${MONO}`;
    ctx.fillText(title.subheading || title.heading, w / 2, y + height * 0.86);
    ctx.textAlign = 'start';
  } else if (title.kind === 'ticker') {
    const height = h * 0.09;
    const y = h - height;
    ctx.fillStyle = 'rgba(7,10,14,0.92)';
    ctx.fillRect(0, y, w, height);
    ctx.fillStyle = accent;
    ctx.fillRect(0, y, w * 0.16, height);
    ctx.fillStyle = '#0b0f14';
    ctx.font = `800 ${Math.round(height * 0.28)}px ${SANS}`;
    ctx.fillText(title.subheading || 'LIVE', w * 0.02, y + height * 0.61);
    ctx.fillStyle = '#eef2f4';
    ctx.font = `600 ${Math.round(height * 0.25)}px ${SANS}`;
    const text = `${title.heading}     •     ${title.subheading}`;
    const metrics = ctx.measureText(text);
    const offset = ((time * 120) % (metrics.width + w * 0.5));
    ctx.fillText(text, w * 0.18 + w - offset, y + height * 0.6);
  } else {
    ctx.fillStyle = 'rgba(7,10,14,0.72)';
    ctx.fillRect(w * 0.06, h * 0.06, w * 0.38, h * 0.12);
    ctx.fillStyle = accent;
    ctx.fillRect(w * 0.06, h * 0.06, w * 0.008, h * 0.12);
    ctx.fillStyle = '#f4f6f7';
    ctx.font = `800 ${Math.round(h * 0.045)}px ${SANS}`;
    ctx.fillText(title.heading, w * 0.09, h * 0.115, w * 0.33);
    ctx.fillStyle = 'rgba(235,241,244,0.75)';
    ctx.font = `600 ${Math.round(h * 0.018)}px ${MONO}`;
    ctx.fillText(title.subheading, w * 0.09, h * 0.15, w * 0.33);
  }
}

function drawInputToContext(ctx: CanvasRenderingContext2D, input: InputDef, project: Project, rect: Rect, time: number, alpha: number, depth: number): void {
  if (alpha <= 0 || depth > 4) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (input.type === 'scene') {
    const scene = project.scenes.find((item) => item.id === input.sceneId) ?? project.scenes.find((item) => item.id === input.id);
    if (scene) {
      for (const layer of scene.layers) {
        const child = project.inputs.find((item) => item.id === layer.inputId);
        if (!child) continue;
        const childRect = {
          x: rect.x + layer.x * rect.width,
          y: rect.y + layer.y * rect.height,
          width: layer.width * rect.width,
          height: layer.height * rect.height,
        };
        drawInputInto(ctx, child, project, childRect, time, alpha * layer.opacity, depth + 1);
      }
    }
  } else {
    drawInputInto(ctx, input, project, rect, time, alpha, depth + 1);
  }
  ctx.restore();
}

function drawInputInto(ctx: CanvasRenderingContext2D, input: InputDef, project: Project, rect: Rect, time: number, alpha: number, depth: number): void {
  if (alpha <= 0 || depth > 4) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();
  if (input.type === 'color') {
    ctx.fillStyle = input.color ?? '#112233';
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  } else if (input.type === 'title') {
    drawTitle(ctx, input.title ?? { kind: 'lower', style: 'bold', heading: '', subheading: '', home: '', away: '', homeScore: 0, awayScore: 0, accent: '#c8f560' }, rect.width, rect.height, time, rect.x, rect.y);
  } else if (input.type === 'demo') {
    drawDemoFeed(ctx, input.demoKind ?? 'wide', rect.width, rect.height, time, input.name, rect.x, rect.y);
  } else if (input.type === 'scene') {
    drawInputToContext(ctx, input, project, rect, time, alpha, depth);
    ctx.restore();
    return;
  } else {
    const runtime = getMedia(input.id);
    const video = runtime?.video;
    const image = runtime?.image;
    if (input.chroma?.virtualBackground && input.chroma.virtualBackground !== 'none') {
      drawVirtualBackground(ctx, rect.x, rect.y, rect.width, rect.height, input.chroma.virtualBackground, time);
    }
    if (video && video.readyState >= 2 && video.videoWidth > 0) {
      if (input.chroma?.enabled) {
        const buffer = getChromaBuffer(input.id, rect.width, rect.height);
        const bctx = buffer.getContext('2d', { willReadFrequently: true });
        if (bctx) {
          bctx.clearRect(0, 0, buffer.width, buffer.height);
          drawCover(bctx, video, video.videoWidth, video.videoHeight, buffer.width, buffer.height, 1);
          applyChroma(buffer, bctx, ctx, rect, input.chroma);
        }
      } else {
        drawCover(ctx, video, video.videoWidth, video.videoHeight, rect.width, rect.height, 1, rect.x, rect.y);
      }
    } else if (image && image.complete && image.naturalWidth > 0) {
      drawCover(ctx, image, image.naturalWidth, image.naturalHeight, rect.width, rect.height, 1, rect.x, rect.y);
    } else {
      drawPlaceholder(ctx, input, rect.width, rect.height, time, rect.x, rect.y);
    }
  }
  ctx.restore();
}

const chromaBuffers = new Map<string, HTMLCanvasElement>();
function getChromaBuffer(id: string, width: number, height: number): HTMLCanvasElement {
  let buffer = chromaBuffers.get(id);
  if (!buffer) {
    buffer = document.createElement('canvas');
    chromaBuffers.set(id, buffer);
  }
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (buffer.width !== w || buffer.height !== h) {
    buffer.width = w;
    buffer.height = h;
  }
  return buffer;
}

export function renderInput(ctx: CanvasRenderingContext2D, input: InputDef, project: Project, w: number, h: number, time: number): void {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  if (input.type === 'scene') {
    drawInputToContext(ctx, input, project, { x: 0, y: 0, width: w, height: h }, time, 1, 0);
  } else {
    drawInputInto(ctx, input, project, { x: 0, y: 0, width: w, height: h }, time, 1, 0);
  }
}

function drawTransformed(ctx: CanvasRenderingContext2D, image: CanvasImageSource, w: number, h: number, transform: { tx?: number; ty?: number; scale?: number; rotate?: number; alpha?: number; perspective?: number; flip?: number }): void {
  ctx.save();
  ctx.globalAlpha = transform.alpha ?? 1;
  ctx.translate(w / 2 + (transform.tx ?? 0) * w, h / 2 + (transform.ty ?? 0) * h);
  if (transform.perspective) {
    const skew = Math.sin((transform.perspective ?? 0) * Math.PI) * 0.28;
    ctx.transform(1, 0, skew, 1, 0, 0);
  }
  ctx.rotate(transform.rotate ?? 0);
  ctx.scale((transform.scale ?? 1) * (transform.flip ?? 1), transform.scale ?? 1);
  ctx.drawImage(image, -w / 2, -h / 2, w, h);
  ctx.restore();
}

export function drawTransition(ctx: CanvasRenderingContext2D, type: TransitionType, from: CanvasImageSource, to: CanvasImageSource, w: number, h: number, progress: number): void {
  const t = easeInOut(progress);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  switch (type) {
    case 'cut':
      ctx.drawImage(progress < 1 ? from : to, 0, 0, w, h);
      break;
    case 'fade':
      ctx.drawImage(from, 0, 0, w, h);
      ctx.save(); ctx.globalAlpha = t; ctx.drawImage(to, 0, 0, w, h); ctx.restore();
      break;
    case 'zoom':
      drawTransformed(ctx, from, w, h, { scale: 1 + t * 0.35, alpha: 1 - t });
      drawTransformed(ctx, to, w, h, { scale: 0.75 + t * 0.25, alpha: t });
      break;
    case 'wipe':
      ctx.drawImage(from, 0, 0, w, h);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w * t, h); ctx.clip(); ctx.drawImage(to, 0, 0, w, h); ctx.restore();
      break;
    case 'slide':
      drawTransformed(ctx, from, w, h, { tx: -t });
      drawTransformed(ctx, to, w, h, { tx: 1 - t });
      break;
    case 'fly':
      drawTransformed(ctx, from, w, h, { tx: -t * 0.5, ty: t * 0.2, scale: 1 - t * 0.2, alpha: 1 - t });
      drawTransformed(ctx, to, w, h, { tx: 1 - t, ty: (1 - t) * -0.15, scale: 0.9 + t * 0.1 });
      break;
    case 'crosszoom':
      drawTransformed(ctx, from, w, h, { scale: 1 + t * 1.8, alpha: 1 - t });
      drawTransformed(ctx, to, w, h, { scale: 0.25 + t * 0.75, alpha: t });
      break;
    case 'flyrotate':
      drawTransformed(ctx, from, w, h, { tx: -t, rotate: -t * 0.3, scale: 1 - t * 0.25, alpha: 1 - t });
      drawTransformed(ctx, to, w, h, { tx: 1 - t, rotate: (1 - t) * 0.3, scale: 0.85 + t * 0.15 });
      break;
    case 'cube':
      drawTransformed(ctx, from, w, h, { tx: -t * 0.5, scale: 1 - t * 0.2, perspective: t, alpha: 1 - t * 0.25 });
      drawTransformed(ctx, to, w, h, { tx: (1 - t) * 0.5, scale: 0.8 + t * 0.2, perspective: t - 1, alpha: t });
      break;
    case 'cubezoom':
      drawTransformed(ctx, from, w, h, { tx: -t * 0.5, scale: 1 + t * 0.4, perspective: t, alpha: 1 - t });
      drawTransformed(ctx, to, w, h, { tx: (1 - t) * 0.5, scale: 0.4 + t * 0.6, perspective: t - 1, alpha: t });
      break;
    case 'verticalWipe':
      ctx.drawImage(from, 0, 0, w, h);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h * t); ctx.clip(); ctx.drawImage(to, 0, 0, w, h); ctx.restore();
      break;
    case 'verticalSlide':
      drawTransformed(ctx, from, w, h, { ty: -t });
      drawTransformed(ctx, to, w, h, { ty: 1 - t });
      break;
    case 'merge':
      ctx.drawImage(from, 0, 0, w, h);
      ctx.save();
      ctx.globalAlpha = t * 0.92;
      const radius = Math.max(1, Math.max(w, h) * 0.8 * smoothstep(t));
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, radius);
      gradient.addColorStop(0, 'rgba(0,0,0,0.45)');
      gradient.addColorStop(0.8, 'rgba(0,0,0,0.1)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      ctx.save(); ctx.globalAlpha = t; ctx.drawImage(to, 0, 0, w, h); ctx.restore();
      break;
  }
}

export function renderOverlay(ctx: CanvasRenderingContext2D, input: InputDef, project: Project, w: number, h: number, time: number): void {
  ctx.clearRect(0, 0, w, h);
  drawInputInto(ctx, input, project, { x: 0, y: 0, width: w, height: h }, time, 1, 0);
}