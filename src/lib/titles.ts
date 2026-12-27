import type { InputDef, TitleData } from '../types';
import { clamp, easeOut, lerp, rgba } from './utils';

const SANS = '"Inter Variable", "Inter", system-ui, "Segoe UI", sans-serif';
const MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

function font(ctx: CanvasRenderingContext2D, weight: number, size: number, family = SANS, style = 'normal'): void {
  ctx.font = `${style} ${weight} ${size}px ${family}`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

function drawLowerThird(ctx: CanvasRenderingContext2D, W: number, H: number, data: TitleData, age: number): void {
  const accent = data.accent || '#c8f560';
  const style = data.style || 'bold';
  const inP = easeOut(clamp(age / 0.55));
  const x = W * 0.058;
  const bottomY = H * 0.888;
  const pad = W * 0.024;
  const stripe = W * 0.009;
  const minPanelW = W * 0.36;
  const maxPanelW = W * 0.56;
  const innerMax = maxPanelW - pad * 2;

  // Measure the heading with the heading font active; the panel is sized from that width.
  font(ctx, 800, W * 0.048);
  const name = fitText(ctx, data.heading || 'Your headline', innerMax);
  const nameW = ctx.measureText(name).width;
  font(ctx, 600, W * 0.0185);
  const sub = fitText(ctx, data.subheading || '', innerMax);
  font(ctx, 700, W * 0.014);
  const kicker = fitText(ctx, (data.kicker || '').toUpperCase(), W * 0.46);
  const kickerW = ctx.measureText(kicker).width;

  const panelW = Math.max(minPanelW, Math.min(maxPanelW, nameW + pad * 2));
  const panelH = sub ? H * 0.205 : H * 0.16;
  const y = bottomY - panelH;
  const kickerH = kicker ? H * 0.047 : 0;

  ctx.save();
  ctx.globalAlpha = inP;
  const slide = (1 - inP) * W * 0.04;
  ctx.translate(slide, 0);

  if (style === 'minimal') {
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, lerp(0, W * 0.058, inP), H * 0.009);
    ctx.fillStyle = 'rgba(6, 10, 15, 0.78)';
    roundRect(ctx, x, y + H * 0.027, panelW, panelH - H * 0.027, W * 0.006);
    ctx.fill();
    if (kicker) {
      font(ctx, 700, W * 0.014);
      ctx.fillStyle = accent;
      ctx.fillText(kicker, x + pad, y + H * 0.075);
    }
    font(ctx, 800, W * 0.048);
    ctx.fillStyle = '#f6f8f4';
    ctx.fillText(name, x + pad, y + panelH * (sub ? 0.64 : 0.78));
    if (sub) {
      font(ctx, 500, W * 0.0185);
      ctx.fillStyle = 'rgba(238, 244, 248, 0.72)';
      ctx.fillText(sub, x + pad, y + panelH * 0.87);
    }
  } else if (style === 'glass') {
    ctx.fillStyle = 'rgba(10, 16, 24, 0.68)';
    roundRect(ctx, x, y, panelW, panelH, W * 0.012);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = Math.max(1, W * 0.0012);
    ctx.stroke();
    ctx.fillStyle = accent;
    roundRect(ctx, x + pad * 0.72, y + pad * 0.7, W * 0.042, H * 0.009, W * 0.0045);
    ctx.fill();
    if (kicker) {
      font(ctx, 700, W * 0.014);
      ctx.fillStyle = rgba(accent, 0.95);
      ctx.fillText(kicker, x + pad + W * 0.056, y + H * 0.083);
    }
    font(ctx, 780, W * 0.048);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name, x + pad, y + panelH * (sub ? 0.63 : 0.77));
    if (sub) {
      font(ctx, 500, W * 0.0185);
      ctx.fillStyle = 'rgba(238, 244, 248, 0.74)';
      ctx.fillText(sub, x + pad, y + panelH * 0.865);
    }
  } else {
    // Bold default: strong accent block and a deep ink panel.
    const panelX = x + stripe + W * 0.004;
    const bodyY = y + kickerH;
    const bodyH = panelH - kickerH;
    ctx.fillStyle = '#0a0f16';
    ctx.fillRect(panelX, bodyY, panelW, bodyH);
    ctx.fillStyle = accent;
    ctx.fillRect(x, bodyY, stripe, bodyH);
    if (kicker) {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + kickerW + pad * 2 + W * 0.012, y);
      ctx.lineTo(x + kickerW + pad * 2 - W * 0.004, y + kickerH);
      ctx.lineTo(x, y + kickerH);
      ctx.closePath();
      ctx.fill();
      font(ctx, 800, W * 0.014);
      ctx.fillStyle = '#0a0f16';
      ctx.fillText(kicker, x + pad * 0.8, y + kickerH * 0.68);
    }
    font(ctx, 820, W * 0.048);
    ctx.fillStyle = '#f7f9f4';
    ctx.fillText(name, panelX + pad, bodyY + bodyH * (sub ? 0.6 : 0.68));
    if (sub) {
      font(ctx, 520, W * 0.0185);
      ctx.fillStyle = 'rgba(236, 242, 248, 0.7)';
      ctx.fillText(sub, panelX + pad, bodyY + bodyH * 0.84);
    }
    ctx.fillStyle = accent;
    ctx.globalAlpha = inP * (0.55 + 0.25 * Math.sin(age * 2.2));
    ctx.fillRect(panelX + panelW - W * 0.008, bodyY, W * 0.004, bodyH);
  }
  ctx.restore();
}

function drawScoreboard(ctx: CanvasRenderingContext2D, W: number, H: number, data: TitleData, age: number): void {
  const accent = data.accent || '#ffb340';
  const style = data.style || 'glass';
  const p = easeOut(clamp(age / 0.5));
  const x = W * 0.04;
  const y = H * 0.045 - (1 - p) * H * 0.03;
  const w = W * 0.44;
  const rowH = W * 0.066;
  const label = (data.subheading || '').trim();
  const labelH = label ? W * 0.027 : 0;
  const h = rowH + labelH;
  const scoreBlock = W * 0.042;
  const home = (data.home || 'HOME').toUpperCase();
  const away = (data.away || 'AWAY').toUpperCase();
  const homeScore = String(data.homeScore ?? 0);
  const awayScore = String(data.awayScore ?? 0);

  ctx.save();
  ctx.globalAlpha = p;

  if (style !== 'minimal') {
    ctx.fillStyle = style === 'glass' ? 'rgba(8, 13, 20, 0.78)' : 'rgba(8, 13, 20, 0.94)';
    roundRect(ctx, x, y, w, h, W * 0.008);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(1, W * 0.001);
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(8, 13, 20, 0.72)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, H * 0.006);
  }

  // Accent cap
  ctx.fillStyle = accent;
  if (style !== 'minimal') {
    roundRect(ctx, x, y, W * 0.008, h, W * 0.004);
    ctx.fill();
  }

  const textY = y + rowH * 0.66;
  const blockY = y + rowH * 0.16;
  const blockH = rowH * 0.68;

  font(ctx, 760, W * 0.0185);
  const homeText = fitText(ctx, home, W * 0.09);
  ctx.fillStyle = '#f4f7f3';
  ctx.fillText(homeText, x + W * 0.024, textY);

  const homeScoreX = x + W * 0.022 + W * 0.102;
  ctx.fillStyle = accent;
  roundRect(ctx, homeScoreX, blockY, scoreBlock, blockH, W * 0.004);
  ctx.fill();
  font(ctx, 800, W * 0.024, MONO);
  ctx.fillStyle = '#081016';
  ctx.textAlign = 'center';
  ctx.fillText(homeScore, homeScoreX + scoreBlock / 2, blockY + blockH * 0.7);

  const awayScoreX = homeScoreX + scoreBlock + W * 0.006;
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  roundRect(ctx, awayScoreX, blockY, scoreBlock, blockH, W * 0.004);
  ctx.fill();
  ctx.fillStyle = '#f6f8f5';
  ctx.fillText(awayScore, awayScoreX + scoreBlock / 2, blockY + blockH * 0.7);
  ctx.textAlign = 'left';

  const awayX = awayScoreX + scoreBlock + W * 0.012;
  const hasTag = Boolean(data.period || data.clock);
  const tagW = W * 0.086;
  const awayMax = Math.max(W * 0.05, x + w - awayX - (hasTag ? tagW + W * 0.022 : W * 0.012));
  font(ctx, 760, W * 0.0185);
  ctx.fillStyle = '#f4f7f3';
  ctx.fillText(fitText(ctx, away, awayMax), awayX, textY);

  if (hasTag) {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRect(ctx, x + w - tagW - W * 0.008, blockY, tagW, blockH, W * 0.004);
    ctx.fill();
    font(ctx, 700, W * 0.0105, MONO);
    ctx.fillStyle = 'rgba(240,245,248,0.7)';
    ctx.textAlign = 'center';
    ctx.fillText((data.period || '').toUpperCase(), x + w - tagW / 2 - W * 0.008, blockY + blockH * 0.33);
    font(ctx, 700, W * 0.016, MONO);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(data.clock || '', x + w - tagW / 2 - W * 0.008, blockY + blockH * 0.74);
    ctx.textAlign = 'left';
  }

  if (label) {
    // Label line used by the earlier build under the score; hidden when empty.
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + W * 0.012, y + rowH, w - W * 0.024, Math.max(1, W * 0.001));
    font(ctx, 650, W * 0.012, MONO);
    ctx.fillStyle = 'rgba(235,241,244,0.74)';
    ctx.fillText(fitText(ctx, label.slice(0, 64).toUpperCase(), w - W * 0.036), x + W * 0.026, y + rowH + labelH * 0.68);
  }

  ctx.restore();
}

function drawTicker(ctx: CanvasRenderingContext2D, W: number, H: number, data: TitleData, age: number): void {
  const accent = data.accent || '#ff5d6c';
  const p = easeOut(clamp(age / 0.5));
  const h = H * 0.07;
  const y = H * 0.915 + (1 - p) * h;
  const text = (data.text || 'Add your ticker text in the control panel').toUpperCase();
  const label = (data.kicker || 'LIVE').toUpperCase();

  ctx.save();
  ctx.globalAlpha = p;
  ctx.fillStyle = 'rgba(7, 11, 17, 0.93)';
  ctx.fillRect(0, y, W, h);
  ctx.fillStyle = accent;
  ctx.fillRect(0, y, W, H * 0.006);

  font(ctx, 800, W * 0.015);
  const labelW = Math.max(W * 0.085, ctx.measureText(label).width + W * 0.036);
  ctx.fillStyle = accent;
  ctx.fillRect(0, y + H * 0.006, labelW, h - H * 0.006);
  ctx.fillStyle = '#081016';
  ctx.fillText(label, W * 0.022, y + h * 0.66);

  ctx.save();
  ctx.beginPath();
  ctx.rect(labelW, y, W - labelW, h);
  ctx.clip();
  font(ctx, 650, W * 0.017);
  const textW = ctx.measureText(text).width;
  const gap = W * 0.06;
  const cycle = textW + gap;
  const offset = (age * W * 0.042) % cycle;
  ctx.fillStyle = '#f5f7f4';
  for (let x = labelW - offset; x < W + cycle; x += cycle) {
    ctx.fillText(text, x, y + h * 0.655);
  }
  ctx.restore();

  // Separator dots
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(W - W * 0.018, y + h * 0.5, W * 0.0035, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawIdent(ctx: CanvasRenderingContext2D, W: number, H: number, data: TitleData, age: number): void {
  const accent = data.accent || '#c8f560';
  const style = data.style || 'glass';
  const p = easeOut(clamp(age / 0.6));
  const heading = (data.heading || 'LUMACAST').toUpperCase();
  const kicker = (data.kicker || 'ORIGINAL LIVE').toUpperCase();
  const cx = W * 0.5;
  const cy = H * 0.46;

  ctx.save();
  ctx.globalAlpha = p;
  ctx.translate(0, (1 - p) * H * 0.025);

  const mark = W * 0.074;
  const gap = W * 0.012;
  const x0 = cx - (mark * 2 + gap) / 2;
  const y0 = cy - mark - H * 0.035;

  ctx.fillStyle = accent;
  roundRect(ctx, x0, y0, mark, mark * 0.86, W * 0.012);
  ctx.fill();
  ctx.fillStyle = style === 'minimal' ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.92)';
  roundRect(ctx, x0 + mark + gap, y0, mark, mark * 0.86, W * 0.012);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(x0 + mark, y0 + mark * 1.14);
  ctx.lineTo(x0 + mark * 1.45, y0 + mark * 1.48);
  ctx.lineTo(x0 + mark, y0 + mark * 1.82);
  ctx.lineTo(x0 + mark * 0.55, y0 + mark * 1.48);
  ctx.closePath();
  ctx.fill();

  font(ctx, 820, W * 0.068);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(fitText(ctx, heading, W * 0.8), cx, cy + H * 0.095);
  font(ctx, 650, W * 0.0155, MONO);
  ctx.fillStyle = accent;
  ctx.fillText(kicker, cx, cy + H * 0.14);
  ctx.textAlign = 'left';
  ctx.restore();
}

export function drawTitle(ctx: CanvasRenderingContext2D, W: number, H: number, input: InputDef, timeSec: number, baseline: number): void {
  if (!input.title) return;
  const age = Math.max(0, timeSec - baseline);
  switch (input.title.kind) {
    case 'score':
      drawScoreboard(ctx, W, H, input.title, age);
      break;
    case 'ticker':
      drawTicker(ctx, W, H, input.title, age);
      break;
    case 'ident':
      drawIdent(ctx, W, H, input.title, age);
      break;
    case 'lower':
    default:
      drawLowerThird(ctx, W, H, input.title, age);
      break;
  }
}
