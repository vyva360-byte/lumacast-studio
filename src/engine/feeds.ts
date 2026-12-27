import { getDemoImage } from '../lib/demoAssets';
import type { DemoKind, InputDef } from '../types';

const SANS = '"Inter Variable", "Inter", system-ui, "Segoe UI", sans-serif';
const MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function drawChecker(ctx: CanvasRenderingContext2D, W: number, H: number, cell = Math.max(8, W / 40)): void {
  ctx.fillStyle = '#111821';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#0c1219';
  for (let y = 0; y < H; y += cell) {
    for (let x = 0; x < W; x += cell) {
      if (((x / cell) | 0) % 2 === ((y / cell) | 0) % 2) ctx.fillRect(x, y, cell, cell);
    }
  }
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

function drawKenBurns(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  W: number,
  H: number,
  time: number,
  phase: number,
  amount = 1,
): void {
  const zoom = 1.04 + 0.032 * Math.sin(time * 0.075 + phase) * amount;
  const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight) * zoom;
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = (W - dw) / 2 + Math.sin(time * 0.1 + phase) * W * 0.012 * amount;
  const dy = (H - dh) / 2 + Math.cos(time * 0.082 + phase) * H * 0.008 * amount;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function drawVignette(ctx: CanvasRenderingContext2D, W: number, H: number, strength = 0.42): void {
  const g = ctx.createRadialGradient(W / 2, H / 2, W * 0.22, W / 2, H / 2, W * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawImageFeed(ctx: CanvasRenderingContext2D, W: number, H: number, time: number, kind: 'wide' | 'skyline' | 'guest' | 'virtual'): void {
  const img = getDemoImage(kind);
  if (!img) {
    drawPlaceholder(ctx, W, H, 'STUDIO FEED', 'Loading demo source…');
    return;
  }
  if (kind === 'wide') {
    drawKenBurns(ctx, img, W, H, time, 0, 0.9);
    // Slow light sweep gives the still feed a live-camera feel.
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sx = ((time * 0.035) % 1.35) * W - W * 0.25;
    const g = ctx.createLinearGradient(sx, 0, sx + W * 0.24, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.07)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.transform(1, 0, -0.22, 1, 0, 0);
    ctx.fillRect(sx, 0, W * 0.24, H);
    ctx.restore();
    drawVignette(ctx, W, H, 0.34);
  } else if (kind === 'skyline') {
    drawKenBurns(ctx, img, W, H, time, 1.4, 1.15);
    const g = ctx.createLinearGradient(0, H * 0.45, 0, H);
    g.addColorStop(0, 'rgba(7, 27, 38, 0)');
    g.addColorStop(1, 'rgba(4, 14, 22, 0.34)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // Aircraft beacon drifting over the river.
    const bx = W * (0.35 + ((time * 0.009) % 0.55));
    const by = H * (0.55 + Math.sin(time * 0.12) * 0.012);
    const pulse = 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(time * 2.2)), 3);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const glow = ctx.createRadialGradient(bx, by, 0, bx, by, W * 0.02);
    glow.addColorStop(0, `rgba(255,244,214,${0.9 * pulse})`);
    glow.addColorStop(0.25, `rgba(255,178,72,${0.45 * pulse})`);
    glow.addColorStop(1, 'rgba(255,178,72,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(bx, by, W * 0.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawVignette(ctx, W, H, 0.36);
  } else if (kind === 'virtual') {
    drawKenBurns(ctx, img, W, H, time, 3.1, 1.08);
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(18, 74, 128, 0.4)');
    g.addColorStop(0.55, 'rgba(30, 42, 96, 0.22)');
    g.addColorStop(1, 'rgba(96, 44, 148, 0.38)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    drawVignette(ctx, W, H, 0.44);
  } else {
    drawKenBurns(ctx, img, W, H, time, 2.2, 1.1);
    const g = ctx.createRadialGradient(W * 0.28, H * 0.3, 0, W * 0.28, H * 0.3, W * 0.6);
    g.addColorStop(0, 'rgba(255, 157, 62, 0.08)');
    g.addColorStop(1, 'rgba(9, 20, 30, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    drawVignette(ctx, W, H, 0.48);
  }
}

function drawBars(ctx: CanvasRenderingContext2D, W: number, H: number, time: number): void {
  const colors = ['#d6d6d6', '#d6d600', '#00d6d6', '#00d600', '#d600d6', '#d60000', '#0000d6'];
  const barH = H * 0.67;
  const barW = W / colors.length;
  colors.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(i * barW, 0, barW + 1, barH);
  });

  const midY = barH;
  const midH = H * 0.085;
  const midColors = ['#0000d6', '#101010', '#d600d6', '#101010', '#00d6d6', '#101010', '#d6d6d6'];
  midColors.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(i * barW, midY, barW + 1, midH);
  });

  const lowY = midY + midH;
  const lowH = H - lowY;
  ctx.fillStyle = '#070b11';
  ctx.fillRect(0, lowY, W, lowH);

  // Moving scan bar
  const scanX = ((time * 0.16) % 1) * W;
  const g = ctx.createLinearGradient(scanX - W * 0.06, 0, scanX + W * 0.06, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.2)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(scanX - W * 0.06, 0, W * 0.12, barH + midH);

  // Center crosshair badge
  const cx = W * 0.5;
  const cy = H * 0.36;
  ctx.strokeStyle = 'rgba(8, 12, 18, 0.62)';
  ctx.lineWidth = Math.max(2, W * 0.002);
  ctx.beginPath();
  ctx.arc(cx, cy, W * 0.082, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - W * 0.12, cy);
  ctx.lineTo(cx + W * 0.12, cy);
  ctx.moveTo(cx, cy - W * 0.12);
  ctx.lineTo(cx, cy + W * 0.12);
  ctx.stroke();

  ctx.fillStyle = 'rgba(6, 10, 15, 0.86)';
  rr(ctx, cx - W * 0.126, cy - H * 0.064, W * 0.252, H * 0.128, W * 0.01);
  ctx.fill();
  ctx.fillStyle = '#f2f5ef';
  ctx.textAlign = 'center';
  ctx.font = `800 ${W * 0.036}px ${SANS}`;
  ctx.fillText('TEST SIGNAL', cx, cy - H * 0.004);
  ctx.font = `600 ${W * 0.0135}px ${MONO}`;
  ctx.fillStyle = '#c8f560';
  ctx.fillText('1280 × 720  ·  30 FPS  ·  REC.709', cx, cy + H * 0.032);
  ctx.textAlign = 'left';

  // Bottom identification block
  ctx.fillStyle = '#c8f560';
  ctx.fillRect(W * 0.045, lowY + lowH * 0.28, W * 0.008, lowH * 0.44);
  ctx.fillStyle = '#f2f5ef';
  ctx.font = `750 ${W * 0.026}px ${SANS}`;
  ctx.fillText('LUMACAST BROADCAST TEST CARD', W * 0.07, lowY + lowH * 0.52);
  ctx.font = `500 ${W * 0.015}px ${MONO}`;
  ctx.fillStyle = 'rgba(226, 234, 242, 0.62)';
  ctx.fillText('PLEASE STAND BY  ·  PROGRAMMING RESUMES SHORTLY', W * 0.07, lowY + lowH * 0.74);

  const tc = time % 3600;
  const mm = Math.floor(tc / 60);
  const ss = Math.floor(tc % 60);
  const ff = Math.floor((tc % 1) * 30);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f2f5ef';
  ctx.font = `700 ${W * 0.028}px ${MONO}`;
  ctx.fillText(`00:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}:${String(ff).padStart(2, '0')}`, W * 0.955, lowY + lowH * 0.54);
  ctx.fillStyle = 'rgba(226, 234, 242, 0.5)';
  ctx.font = `600 ${W * 0.013}px ${MONO}`;
  ctx.fillText('TIMECODE · 30', W * 0.955, lowY + lowH * 0.75);
  ctx.textAlign = 'left';
}

function drawCountdown(ctx: CanvasRenderingContext2D, W: number, H: number, time: number): void {
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.36, 0, W * 0.5, H * 0.5, W * 0.75);
  bg.addColorStop(0, '#12202a');
  bg.addColorStop(0.55, '#0a121a');
  bg.addColorStop(1, '#05080d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Soft colour fields
  const blobA = ctx.createRadialGradient(W * 0.18, H * 0.22, 0, W * 0.18, H * 0.22, W * 0.4);
  blobA.addColorStop(0, 'rgba(200, 245, 96, 0.13)');
  blobA.addColorStop(1, 'rgba(200, 245, 96, 0)');
  ctx.fillStyle = blobA;
  ctx.fillRect(0, 0, W, H);
  const blobB = ctx.createRadialGradient(W * 0.86, H * 0.78, 0, W * 0.86, H * 0.78, W * 0.42);
  blobB.addColorStop(0, 'rgba(255, 179, 64, 0.13)');
  blobB.addColorStop(1, 'rgba(255, 179, 64, 0)');
  ctx.fillStyle = blobB;
  ctx.fillRect(0, 0, W, H);

  // Fine grid
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = W * 0.05; x < W; x += W * 0.05) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = H * 0.08; y < H; y += H * 0.08) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  const cycle = 30;
  const inCycle = time % cycle;
  const remaining = Math.max(1, Math.ceil(cycle - inCycle));
  const progress = inCycle / cycle;

  // Top bar
  ctx.fillStyle = '#c8f560';
  rr(ctx, W * 0.055, H * 0.085, W * 0.028, W * 0.028, W * 0.007);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  rr(ctx, W * 0.055 + W * 0.035, H * 0.085, W * 0.028, W * 0.028, W * 0.007);
  ctx.fill();
  ctx.fillStyle = '#f4f7f2';
  ctx.font = `800 ${W * 0.018}px ${SANS}`;
  ctx.fillText('LUMACAST', W * 0.132, H * 0.112);
  ctx.fillStyle = 'rgba(230,238,244,0.55)';
  ctx.font = `600 ${W * 0.0115}px ${MONO}`;
  ctx.fillText('STUDIO COUNTDOWN', W * 0.132, H * 0.142);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffb340';
  ctx.font = `700 ${W * 0.0125}px ${MONO}`;
  ctx.fillText('UP NEXT  ·  LIVE AT 19:00', W * 0.945, H * 0.112);
  ctx.textAlign = 'left';

  // Countdown ring
  const cx = W * 0.5;
  const cy = H * 0.45;
  const radius = W * 0.128;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = W * 0.013;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Tick marks
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const inner = radius + W * 0.022;
    const outer = inner + (i % 5 === 0 ? W * 0.015 : W * 0.007);
    ctx.strokeStyle = i % 5 === 0 ? 'rgba(235,242,247,0.45)' : 'rgba(235,242,247,0.17)';
    ctx.lineWidth = Math.max(1, W * 0.0015);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
    ctx.stroke();
  }

  const grad = ctx.createLinearGradient(-radius, -radius, radius, radius);
  grad.addColorStop(0, '#c8f560');
  grad.addColorStop(1, '#ffb340');
  ctx.strokeStyle = grad;
  ctx.lineWidth = W * 0.013;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  ctx.stroke();
  ctx.lineCap = 'butt';

  const dotA = -Math.PI / 2 + Math.PI * 2 * progress;
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#c8f560';
  ctx.shadowBlur = W * 0.018;
  ctx.beginPath();
  ctx.arc(Math.cos(dotA) * radius, Math.sin(dotA) * radius, W * 0.009, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f7faf6';
  ctx.font = `800 ${W * 0.122}px ${SANS}`;
  ctx.fillText(String(remaining).padStart(2, '0'), 0, W * 0.026);
  ctx.fillStyle = 'rgba(228, 237, 244, 0.58)';
  ctx.font = `700 ${W * 0.0115}px ${MONO}`;
  ctx.fillText('SECONDS TO AIR', 0, W * 0.063);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${W * 0.046}px ${SANS}`;
  ctx.fillText('EVENING EDITION', cx, H * 0.775);
  ctx.fillStyle = 'rgba(227, 236, 243, 0.62)';
  ctx.font = `500 ${W * 0.0165}px ${SANS}`;
  ctx.fillText('The stories shaping today, with Maya Chen', cx, H * 0.827);

  // Progress dots
  const dots = 5;
  for (let i = 0; i < dots; i++) {
    const active = Math.floor(progress * dots) === i;
    ctx.fillStyle = active ? '#c8f560' : 'rgba(255,255,255,0.18)';
    rr(ctx, cx - (dots * W * 0.035) / 2 + i * W * 0.035 - W * 0.006, H * 0.875, W * 0.02, W * 0.004, W * 0.002);
    ctx.fill();
  }
  ctx.textAlign = 'left';
}

export function drawDemoFeed(ctx: CanvasRenderingContext2D, kind: DemoKind | undefined, name: string, W: number, H: number, time: number): void {
  switch (kind) {
    case 'wide':
      drawImageFeed(ctx, W, H, time, 'wide');
      break;
    case 'skyline':
      drawImageFeed(ctx, W, H, time, 'skyline');
      break;
    case 'guest':
      drawImageFeed(ctx, W, H, time, 'guest');
      break;
    case 'virtual':
      drawImageFeed(ctx, W, H, time, 'virtual');
      break;
    case 'bars':
      drawBars(ctx, W, H, time);
      break;
    case 'countdown':
      drawCountdown(ctx, W, H, time);
      break;
    default:
      drawPlaceholder(ctx, W, H, 'DEMO SOURCE', name);
  }
}

export function drawPlaceholder(ctx: CanvasRenderingContext2D, W: number, H: number, label: string, sub: string): void {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#121b25');
  g.addColorStop(1, '#080c12');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += W * 0.0625) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += H * 0.111) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  const size = W * 0.085;
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  rr(ctx, W / 2 - size / 2, H * 0.36, size, size, W * 0.018);
  ctx.fill();
  ctx.strokeStyle = 'rgba(200,245,96,0.75)';
  ctx.lineWidth = Math.max(2, W * 0.0035);
  ctx.beginPath();
  ctx.moveTo(W / 2 - size * 0.16, H * 0.36 + size * 0.3);
  ctx.lineTo(W / 2 + size * 0.22, H * 0.36 + size * 0.5);
  ctx.lineTo(W / 2 - size * 0.16, H * 0.36 + size * 0.7);
  ctx.closePath();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#eef3f6';
  ctx.font = `750 ${W * 0.027}px ${SANS}`;
  ctx.fillText(fit(ctx, sub, W * 0.8), W / 2, H * 0.61);
  ctx.fillStyle = 'rgba(200,245,96,0.82)';
  ctx.font = `700 ${W * 0.012}px ${MONO}`;
  ctx.fillText(label.toUpperCase(), W / 2, H * 0.655);
  ctx.textAlign = 'left';
}

export function drawAudioCard(
  ctx: CanvasRenderingContext2D,
  input: InputDef,
  W: number,
  H: number,
  time: number,
  spectrum: number[] | null,
): void {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#101c26');
  g.addColorStop(0.55, '#0b141d');
  g.addColorStop(1, '#080d13');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.24, H * 0.2, 0, W * 0.24, H * 0.2, W * 0.6);
  glow.addColorStop(0, 'rgba(79, 214, 255, 0.12)');
  glow.addColorStop(0.5, 'rgba(200, 245, 96, 0.055)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += W * 0.054) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }

  // Header
  ctx.fillStyle = input.muted ? '#ffb340' : '#c8f560';
  ctx.beginPath();
  ctx.arc(W * 0.069, H * 0.145, W * 0.007, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(228, 237, 244, 0.62)';
  ctx.font = `700 ${W * 0.013}px ${MONO}`;
  ctx.fillText(input.muted ? 'AUDIO INPUT  ·  MUTED' : 'AUDIO INPUT  ·  IN MIX', W * 0.088, H * 0.152);

  ctx.fillStyle = '#f5f8f5';
  ctx.font = `800 ${W * 0.052}px ${SANS}`;
  ctx.fillText(fit(ctx, input.name, W * 0.82), W * 0.066, H * 0.265);

  // Spectrum bars
  const count = spectrum && spectrum.some((v) => v > 0.005) ? spectrum.length : 56;
  const bars = 56;
  const left = W * 0.068;
  const right = W * 0.932;
  const baseY = H * 0.76;
  const maxH = H * 0.31;
  const gap = (right - left) / bars;
  for (let i = 0; i < bars; i++) {
    let v: number;
    if (spectrum && spectrum.some((q) => q > 0.005)) {
      const idx = Math.min(spectrum.length - 1, Math.floor((i / bars) * count));
      v = spectrum[idx] ?? 0;
    } else {
      const env = 0.34 + 0.3 * Math.sin((i / bars) * Math.PI);
      const wave = Math.abs(Math.sin(time * 1.8 + i * 0.42)) * 0.55 + Math.abs(Math.sin(time * 0.9 + i * 0.19)) * 0.45;
      v = 0.08 + env * wave * 0.82;
    }
    const bh = Math.max(H * 0.008, maxH * Math.min(1, Math.pow(v, 1.15)));
    const grad = ctx.createLinearGradient(0, baseY - bh, 0, baseY);
    grad.addColorStop(0, '#c8f560');
    grad.addColorStop(0.55, '#6fe6a5');
    grad.addColorStop(1, '#4fd6ff');
    ctx.fillStyle = grad;
    rr(ctx, left + i * gap + gap * 0.18, baseY - bh, gap * 0.64, bh, gap * 0.3);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(left, baseY + H * 0.016, right - left, Math.max(1, H * 0.002));

  ctx.fillStyle = 'rgba(226, 235, 243, 0.52)';
  ctx.font = `600 ${W * 0.0125}px ${MONO}`;
  ctx.fillText('STEREO  ·  MASTER BUS', W * 0.068, H * 0.88);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round((input.muted ? 0 : input.volume) * 100)}% LEVEL`, W * 0.932, H * 0.88);
  ctx.textAlign = 'left';
}
