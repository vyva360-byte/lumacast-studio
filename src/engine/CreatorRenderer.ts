import { audioEngine } from '../audio/AudioEngine';
import { getMediaRuntime } from '../lib/media';
import { drawTitle } from '../lib/titles';
import { coverCrop, hexToRgb } from '../lib/utils';
import type { InputDef } from '../types';
import { drawAudioCard, drawDemoFeed, drawPlaceholder } from './feeds';

function drawCover(ctx: CanvasRenderingContext2D, source: CanvasImageSource, sw: number, sh: number, W: number, H: number): void {
  const crop = coverCrop(sw, sh, W, H);
  ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, W, H);
}

/**
 * Draws one input for the creator timeline preview and export. This is the
 * file-backed subset of the StudioEngine renderer: video, image, audio, demo,
 * color and title sources. Live captures and scenes are not timeline sources.
 */
export function renderCreatorInput(
  ctx: CanvasRenderingContext2D,
  input: InputDef,
  W: number,
  H: number,
  time: number,
  baseline = Math.max(0, time - 3),
): void {
  switch (input.type) {
    case 'demo':
      drawDemoFeed(ctx, input.demoKind, input.name, W, H, time);
      return;
    case 'color': {
      const color = input.color || '#14405c';
      const [r, g, b] = hexToRgb(color);
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, color);
      grad.addColorStop(1, `rgb(${Math.max(0, r - 26)}, ${Math.max(0, g - 26)}, ${Math.max(0, b - 26)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    case 'title':
      drawTitle(ctx, W, H, input, time, baseline);
      return;
    case 'image': {
      const img = getMediaRuntime(input.id)?.image;
      if (img && img.complete && img.naturalWidth > 0) {
        const fx = input.effects;
        ctx.save();
        ctx.filter = fx ? `brightness(${fx.brightness}%) contrast(${fx.contrast}%) saturate(${fx.saturation}%)` : 'none';
        if (input.kenBurns === false) {
          drawCover(ctx, img, img.naturalWidth, img.naturalHeight, W, H);
        } else {
          const zoom = 1.035 + 0.03 * Math.sin(time * 0.07);
          const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight) * zoom;
          const dw = img.naturalWidth * scale;
          const dh = img.naturalHeight * scale;
          ctx.drawImage(img, (W - dw) / 2 + Math.sin(time * 0.09) * W * 0.008, (H - dh) / 2, dw, dh);
        }
        ctx.restore();
      } else {
        drawPlaceholder(ctx, W, H, input.loadError ? 'MEDIA OFFLINE' : 'IMAGE SOURCE', input.name);
      }
      return;
    }
    case 'camera':
    case 'screen':
    case 'video': {
      const video = getMediaRuntime(input.id)?.video;
      if (!video || video.readyState < 2 || video.videoWidth === 0) {
        drawPlaceholder(ctx, W, H, input.loadError ? 'MEDIA OFFLINE' : 'VIDEO SOURCE', input.name);
        return;
      }
      const fx = input.effects;
      ctx.save();
      ctx.filter = fx ? `brightness(${fx.brightness}%) contrast(${fx.contrast}%) saturate(${fx.saturation}%)` : 'none';
      drawCover(ctx, video, video.videoWidth, video.videoHeight, W, H);
      ctx.restore();
      return;
    }
    case 'audio':
    case 'mic': {
      drawAudioCard(ctx, input, W, H, time, audioEngine.getSpectrum(input.id, 56));
      return;
    }
    default:
      drawPlaceholder(ctx, W, H, 'SOURCE', input.name);
  }
}
