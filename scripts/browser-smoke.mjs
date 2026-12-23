import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function findChromium() {
  if (process.env.CHROMIUM_EXECUTABLE && existsSync(process.env.CHROMIUM_EXECUTABLE)) return process.env.CHROMIUM_EXECUTABLE;
  const roots = [
    join(process.env.HOME || '/root', '.cache', 'ms-playwright'),
    'C:\\Users\\Victor M\\AppData\\Local\\ms-playwright',
  ];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidates = [
        join(root, entry.name, 'chrome-linux', 'chrome'),
        join(root, entry.name, 'chrome-linux64', 'chrome'),
        join(root, entry.name, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
        join(root, entry.name, 'chrome-win64', 'chrome.exe'),
      ];
      const found = candidates.find((path) => existsSync(path));
      if (found) return found;
    }
  }
  return undefined;
}


const PORT = 4300 + Math.floor(Math.random() * 500);
const URL = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, [join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: process.cwd(),
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
server.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });

const results = [];
const log = (message) => console.log(`[browser-smoke] ${message}`);
const check = (name, condition, details = '') => {
  results.push({ name, pass: Boolean(condition), details });
  if (!condition) throw new Error(`${name}${details ? `: ${details}` : ''}`);
};
const executablePath = findChromium();
const launchOptions = executablePath ? { executablePath } : {};

let browser;
try {
  log(`launching ${executablePath ?? 'playwright chromium'}`);
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(URL);
      if (response.ok) { ready = true; break; }
    } catch { /* wait */ }
    await delay(250);
  }
  if (!ready) throw new Error(`Preview server did not start: ${serverLog}`);
  browser = await chromium.launch({ ...launchOptions, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const location = message.location();
    const text = message.text();
    const expected = location?.url?.startsWith('https://ingest.test/whip')
      || (text === 'Failed to load resource: net::ERR_FAILED' && location?.url?.startsWith('https://timeout.test/whip'));
    if (expected) return;
    errors.push(`console: ${text}${location?.url ? ` @ ${location.url}` : ''}`);
  });

  log('opening app');
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas[aria-label="Program monitor"]');
  await delay(1200);
  log('app rendered');
  check('App renders', await page.locator('.brand strong').textContent() === 'LumaCast');
  check('No startup page errors', errors.length === 0, errors.join(' | '));

  const canvasStats = async (label) => page.locator(`canvas[aria-label="${label}"]`).evaluate((canvas) => {
    const ctx = canvas.getContext('2d');
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let nonBlack = 0;
    let samples = 0;
    for (let i = 0; i < data.length; i += 4 * 97) {
      samples++;
      if (data[i] + data[i + 1] + data[i + 2] > 24) nonBlack++;
    }
    return { width: canvas.width, height: canvas.height, nonBlackRatio: nonBlack / samples };
  });
  const previewBefore = await canvasStats('Preview monitor');
  const programBefore = await canvasStats('Program monitor');
  check('Preview canvas has rendered pixels', previewBefore.nonBlackRatio > 0.1, JSON.stringify(previewBefore));
  check('Program canvas has rendered pixels', programBefore.nonBlackRatio > 0.1, JSON.stringify(programBefore));

  log('testing cut');
  await page.locator('.input-card', { hasText: 'City Skyline' }).click();
  await page.locator('.input-card', { hasText: 'City Skyline' }).getByRole('button', { name: 'PVW' }).click();
  await delay(200);
  check('PVW selection changes preview', await page.locator('.preview .monitor-input').textContent() === 'City Skyline');
  await page.locator('.cut-btn').click();
  await delay(200);
  check('Cut changes program', await page.locator('.program .monitor-input').textContent() === 'City Skyline');

  await page.locator('.input-card', { hasText: 'Studio Wide' }).click();
  await page.locator('.input-card', { hasText: 'Studio Wide' }).getByRole('button', { name: 'PVW' }).click();
  log('testing take');
  await page.locator('select').first().selectOption('wipe');
  await page.locator('.take-btn').click();
  await delay(100);
  const transitionState = await page.locator('.monitor-footer').textContent();
  check('Take starts selected transition', transitionState.includes('Wipe'), transitionState);
  await delay(900);
  check('Take completes to preview input', await page.locator('.program .monitor-input').textContent() === 'Studio Wide');

  log('testing tbar');
  const tbar = page.locator('input[aria-label="Manual transition T-bar"]');
  await page.locator('.input-card', { hasText: 'City Skyline' }).click();
  await page.locator('.input-card', { hasText: 'City Skyline' }).getByRole('button', { name: 'PVW' }).click();
  await tbar.evaluate((input) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '0.5');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await delay(200);
  const manual = await page.locator('.monitor-footer').textContent();
  check('T-bar starts manual transition', manual.includes('50%'), manual);
  await tbar.evaluate((input) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '1');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await delay(200);
  check('T-bar completes to preview', await page.locator('.program .monitor-input').textContent() === 'City Skyline');

  log('testing ftb');
  await page.locator('.ftb-btn').click();
  await delay(900);
  const ftbPixels = await canvasStats('Program output canvas');
  check('Fade to black darkens program', ftbPixels.nonBlackRatio < 0.05, JSON.stringify(ftbPixels));
  await page.locator('.ftb-btn').click();
  await delay(900);

  log('testing scene');
  await page.locator('.scene-card', { hasText: 'Talk Show' }).click();
  await page.locator('.scene-card', { hasText: 'Talk Show' }).dblclick();
  await delay(1000);
  check('Scene takes to program', await page.locator('.program .monitor-input').textContent() === 'Talk Show');
  const scenePixels = await canvasStats('Program monitor');
  check('Scene renders layers', scenePixels.nonBlackRatio > 0.1, JSON.stringify(scenePixels));

  log('testing title and audio');
  await page.locator('.input-card', { hasText: 'Studio Wide' }).click();
  await page.getByRole('tab', { name: 'Title' }).click();
  await page.locator('.input-card', { hasText: 'Lower Third' }).click();
  await page.locator('.inspector-panel input').nth(0).fill('QA Anchor');
  await page.locator('.inspector-panel input').nth(1).fill('VERIFIED LIVE');
  await delay(200);
  check('Title edit persists in project state', await page.locator('.inspector-panel input').nth(0).inputValue() === 'QA Anchor');

  await page.getByRole('tab', { name: 'Audio' }).click();
  const volume = page.locator('.inspector-panel input[type="range"]').first();
  await volume.evaluate((input) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '0.42');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  check('Audio control accepts changes', await volume.inputValue() === '0.42');

  log('testing recording');
  const recordButton = page.locator('.record-btn');
  await recordButton.click();
  await delay(1600);
  check('Recording starts', (await recordButton.textContent()).includes('Stop Rec'));
  const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
  await recordButton.click();
  const download = await downloadPromise;
  check('Recording downloads WebM', download.suggestedFilename().endsWith('.webm'), download.suggestedFilename());
  await delay(300);

  log('testing replay');
  await page.locator('.output-buttons').getByRole('button', { name: 'Replay', exact: true }).click();
  await page.locator('.replay-modal').getByRole('button', { name: 'Capture Replay' }).click();
  await delay(2500);
  check('Replay clip is created', await page.locator('.replay-modal .clip-card').count() > 0);
  await page.locator('.replay-modal .clip-card').first().getByRole('button', { name: 'Play replay' }).click();
  await delay(300);
  check('Replay inserts an input', await page.locator('.input-card', { hasText: 'Replay' }).count() > 0);
  await page.locator('.replay-modal .modal-header .icon-btn').click();
  await delay(200);

  log('testing save/open');
  const saveDownload = page.waitForEvent('download', { timeout: 10000 });
  await page.getByRole('button', { name: 'Save' }).click();
  const saved = await saveDownload;
  check('Project saves', saved.suggestedFilename().endsWith('.lumacast.json'), saved.suggestedFilename());
  const savedPath = await saved.path();
  if (savedPath) {
    await page.locator('input[type="file"]').setInputFiles(savedPath);
    await delay(500);
    check('Project reopens', await page.locator('.toast').filter({ hasText: 'Project opened' }).count() > 0);
  }

  log('testing clean output');
  const popupPromise = page.waitForEvent('popup', { timeout: 10000 });
  await page.getByRole('button', { name: 'Output' }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  const outputState = await popup.locator('video#out').evaluate((video) => ({
    hasStream: Boolean(video.srcObject),
    videoTracks: video.srcObject?.getVideoTracks?.().length ?? 0,
    audioTracks: video.srcObject?.getAudioTracks?.().length ?? 0,
  }));
  check('Clean output opens with Program media', outputState.hasStream && outputState.videoTracks > 0, JSON.stringify(outputState));
  await popup.close();

  log('testing WHIP validation');
  await page.route('https://ingest.test/whip', (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'denied' }));
  await page.getByRole('button', { name: 'Stream' }).click();
  await page.locator('input[type="url"]').fill('http://insecure.example/whip');
  await page.getByRole('button', { name: 'Go Live' }).click();
  await delay(300);
  check('WHIP rejects non-HTTPS', (await page.locator('.stream-state').textContent()).toLowerCase().includes('error'));
  await page.locator('input[type="url"]').fill('https://ingest.test/whip');
  await page.getByRole('button', { name: 'Go Live' }).click();
  await delay(1000);
  const failedState = await page.locator('.stream-state').textContent();
  check('WHIP surfaces ingest failure', failedState.includes('500') || failedState.toLowerCase().includes('rejected'), failedState);

  await page.route('https://timeout.test/whip', async (route) => {
    await delay(18000);
    try { await route.abort(); } catch { /* closed */ }
  });
  await page.locator('input[type="url"]').fill('https://timeout.test/whip');
  await page.getByRole('button', { name: 'Go Live' }).click();
  await delay(16000);
  const timeoutState = await page.locator('.stream-state').textContent();
  check('WHIP times out cleanly', timeoutState.toLowerCase().includes('timed out'), timeoutState);

  log('checking final errors');
  check('No runtime page errors', errors.length === 0, errors.join(' | '));
  console.log(JSON.stringify({ ok: true, results }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ ok: false, results, error: error instanceof Error ? error.message : String(error), serverLog }, null, 2));
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}