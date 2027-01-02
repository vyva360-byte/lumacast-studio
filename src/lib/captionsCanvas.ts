/** Canvas text overlay for creator captions/localization preview. */
export function drawCaption(ctx: CanvasRenderingContext2D, text: string, width: number, height: number): void {
  if (!text.trim()) return;
  const margin = Math.round(width * 0.06);
  const maxWidth = width - margin * 2;
  const fontSize = Math.max(20, Math.round(height * 0.042));
  ctx.save();
  ctx.font = `600 ${fontSize}px Inter Variable, Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  const lineHeight = fontSize * 1.25;
  const blockHeight = lineHeight * lines.length;
  const bottom = height - height * 0.07;
  ctx.fillStyle = 'rgba(0,0,0,0.68)';
  const boxY = bottom - blockHeight - fontSize * 0.25;
  ctx.fillRect(width * 0.08, boxY, width * 0.84, blockHeight + fontSize * 0.5);
  ctx.fillStyle = '#ffffff';
  lines.forEach((value, index) => {
    ctx.fillText(value, width / 2, bottom - (lines.length - index - 1) * lineHeight);
  });
  ctx.restore();
}