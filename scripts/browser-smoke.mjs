#!/usr/bin/env node
// End-to-end browser smoke test for LumaCast Studio.
// Run `npm run build` first, then `npm run test:browser` (needs Playwright Chromium: `npx playwright install chromium`).

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lumacast-smoke-'));
const PROGRAM = 'canvas[aria-label="Program monitor"]';
const PREVIEW = 'canvas[aria-label="Preview monitor"]';

let server = null;
let browser = null;
let passed = 0;
let failedStep = '';
const pageErrors = [];
const consoleErrors = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function step(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok ${String(passed).padStart(2, '0')} - ${name}`);
  } catch (error) {
    failedStep = name;
    console.error(`  FAIL - ${name}`);
    throw error;
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) {
      throw new Error(`Preview server exited early with code ${server.exitCode}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Preview server did not answer at ${url}`);
}

async function stopServer() {
  if (!server) return;
  const proc = server;
  server = null;
  if (process.platform !== 'win32' && proc.pid) {
    try {
      process.kill(-proc.pid, 'SIGTERM');
      return;
    } catch {
      // Fall through to a direct kill.
    }
  }
  try {
    proc.kill('SIGTERM');
  } catch {
    // Already gone.
  }
}

const tile = (page, name) => page.locator(`.input-tile[aria-label^="${name}."]`);
const tileNames = (page) =>
  page.locator('.input-tile .tile-name').evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? '').trim()));
const sourceName = (page, bus) =>
  page.locator(bus === 'program' ? '.monitor-program .monitor-source-name' : '.monitor-preview .monitor-source-name').innerText();

async function canvasStats(page, selector, region = [0, 0, 1, 1]) {
  return page.evaluate(
    ({ selector, region }) => {
      const canvas = document.querySelector(selector);
      if (!(canvas instanceof HTMLCanvasElement)) return null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const x0 = Math.max(0, Math.floor(canvas.width * region[0]));
      const y0 = Math.max(0, Math.floor(canvas.height * region[1]));
      const x1 = Math.min(canvas.width, Math.ceil(canvas.width * region[2]));
      const y1 = Math.min(canvas.height, Math.ceil(canvas.height * region[3]));
      const data = ctx.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
      let count = 0;
      let total = 0;
      let nonBlack = 0;
      let hash = 2166136261;
      for (let i = 0; i < data.length; i += 4 * 11) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        total += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (r + g + b > 36) nonBlack += 1;
        count += 1;
        hash ^= (r << 16) ^ (g << 8) ^ b;
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      return { avg: total / count, nonBlack: nonBlack / count, hash, width: canvas.width, height: canvas.height };
    },
    { selector, region },
  );
}

async function setRange(locator, value) {
  await locator.evaluate((el, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, String(next));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function meterLevels(locator) {
  return locator.evaluate((root) =>
    Array.from(root.querySelectorAll('.stereo-meter .meter-fill')).map((fill) => {
      const match = /scaleY\(([^)]+)\)/.exec(fill.style.transform || '');
      return match ? Number(match[1]) : 0;
    }),
  );
}

async function canvasPixels(page, selector, points) {
  return page.evaluate(
    ({ selector, points }) => {
      const canvas = document.querySelector(selector);
      if (!(canvas instanceof HTMLCanvasElement)) return null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      return points.map(([x, y]) => Array.from(ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data));
    },
    { selector, points },
  );
}

async function waitForTileReady(page, name, timeout = 12000) {
  await page.waitForFunction(
    (tileName) => {
      const el = document.querySelector(`.input-tile[aria-label^="${tileName}."]`);
      return Boolean(el) && !el.querySelector('.tile-status') && !el.classList.contains('has-error');
    },
    name,
    { timeout },
  );
}

async function dispatchFileDragStart(page, name, mime, bytes) {
  await page.evaluate(
    ({ name, mime, bytes }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], name, { type: mime }));
      window.__lumacastSmokeTransfer = transfer;
      const target = document.querySelector('.app-shell');
      for (const type of ['dragenter', 'dragover']) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
      }
    },
    { name, mime, bytes: Array.from(bytes) },
  );
}

async function dispatchFileDrop(page) {
  await page.evaluate(() => {
    const transfer = window.__lumacastSmokeTransfer;
    const target = document.querySelector('.app-shell');
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    delete window.__lumacastSmokeTransfer;
  });
}

async function storedAssetKeys(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('lumacast-assets', 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('assets')) request.result.createObjectStore('assets');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('assets', 'readonly');
          const keys = tx.objectStore('assets').getAllKeys();
          keys.onerror = () => reject(keys.error);
          keys.onsuccess = () => {
            db.close();
            resolve(keys.result.map((key) => String(key)));
          };
        };
      }),
  );
}

async function solidPngBytes(page, fill) {
  return page.evaluate(async (color) => {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 48, 48);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, fill);
}

async function main() {
  const distIndex = path.join(root, 'dist', 'index.html');
  if (!existsSync(distIndex)) {
    throw new Error('dist/index.html is missing. Run "npm run build" before the browser smoke test.');
  }

  const port = await getFreePort();
  const url = `http://127.0.0.1:${port}/`;
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  server = spawn(npx, ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: root,
    detached: process.platform !== 'win32',
    stdio: 'ignore',
  });

  await waitForServer(url);

  const executablePath = process.env.CHROMIUM_EXECUTABLE || undefined;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'],
    });
  } catch (error) {
    const hint = executablePath
      ? `Could not start CHROMIUM_EXECUTABLE=${executablePath}: ${error.message}`
      : `Could not start Playwright Chromium. Run "npx playwright install chromium" (Linux CI also needs "npx playwright install-deps chromium"). ${error.message.split('\n')[0]}`;
    throw new Error(hint);
  }

  const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    const text = message.text();
    // The mocked WHIP endpoint answers 500 on purpose; the browser logs that failed request.
    if (message.type() === 'error' && !/favicon/i.test(text) && !/status of 500/i.test(text) && !/whip-smoke/.test(message.location().url ?? '')) {
      consoleErrors.push(text);
    }
  });

  console.log('LumaCast Studio browser smoke test');

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-shell');
  await page.waitForFunction(
    (selector) => {
      const canvas = document.querySelector(selector);
      return canvas instanceof HTMLCanvasElement && canvas.width >= 320 && canvas.height >= 180;
    },
    PROGRAM,
    { timeout: 15000 },
  );
  await page.waitForTimeout(1100);

  await step('app loads with the seeded production and live canvases', async () => {
    assert((await page.title()).includes('LumaCast Studio'), 'Page title is missing LumaCast Studio');
    assert((await page.locator('input[aria-label="Production name"]').inputValue()) === 'Evening Edition', 'Seeded production name');
    assert((await tileNames(page)).length === 11, `Expected 11 seeded inputs, saw ${(await tileNames(page)).length}`);
    const preview = await canvasStats(page, PREVIEW);
    const program = await canvasStats(page, PROGRAM);
    assert(preview && preview.width === 1280 && preview.height === 720, 'Preview canvas is not 1280x720');
    assert(program && program.width === 1280 && program.height === 720, 'Program canvas is not 1280x720');
    assert(preview.avg > 8 && preview.nonBlack > 0.2, `Preview canvas looks blank (avg ${preview?.avg})`);
    assert(program.avg > 8 && program.nonBlack > 0.2, `Program canvas looks blank (avg ${program?.avg})`);
  });

  await step('queue, Cut, transition effect and Take drive the Program bus', async () => {
    await tile(page, 'Skyline Live').click();
    assert((await sourceName(page, 'preview')) === 'Skyline Live', 'Clicking a tile should queue it in Preview');
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Skyline Live', 'Cut should move Preview to Program');
    await page.waitForTimeout(250);
    const cutStats = await canvasStats(page, PROGRAM);
    assert(cutStats && cutStats.avg > 8, 'Program canvas went blank after Cut');

    await tile(page, 'Studio Wide').click();
    const wipe = page.getByRole('button', { name: 'Wipe transition', exact: true });
    await wipe.click();
    assert((await wipe.getAttribute('aria-pressed')) === 'true', 'Wipe effect should be selected');
    await page.locator('.take-btn').click();
    await page.waitForTimeout(1300);
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Take should move the queued source to Program');
    const takeStats = await canvasStats(page, PROGRAM);
    assert(takeStats && takeStats.avg > 8, 'Program canvas went blank after Take');
  });

  await step('T-bar keyboard mix commits and a scene renders on Program', async () => {
    await tile(page, 'Test Bars').click();
    const tbar = page.locator('[aria-label="Manual transition T-bar"]');
    await tbar.focus();
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(1200);
    assert((await sourceName(page, 'program')) === 'Test Bars', 'T-bar at 100% should commit Preview to Program');

    await tile(page, 'Anchor + Guest').click();
    await page.locator('.take-btn').click();
    await page.waitForTimeout(1300);
    assert((await sourceName(page, 'program')) === 'Anchor + Guest', 'Take should put the scene on Program');
    const sceneStats = await canvasStats(page, PROGRAM);
    assert(sceneStats && sceneStats.avg > 8 && sceneStats.nonBlack > 0.2, 'Scene should render non-blank Program video');
  });

  let addedColour = '';
  await step('added Colour input can be undone and redone from buttons and keyboard', async () => {
    const before = await tileNames(page);
    await page.locator('.footer-add').click();
    await page.getByRole('dialog', { name: 'Add an input' }).waitFor({ state: 'visible' });
    await page.locator('.add-card', { hasText: 'Colour' }).first().click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before.length);
    addedColour = (await tileNames(page)).find((name) => !before.includes(name)) ?? '';
    assert(addedColour.startsWith('Colour'), `New colour input name was "${addedColour}"`);
    assert((await page.getByRole('dialog').count()) === 0, 'Add Input dialog should close after adding');

    const undoBtn = page.getByRole('button', { name: 'Undo last edit' });
    const redoBtn = page.getByRole('button', { name: 'Redo last undone edit' });
    await undoBtn.click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count, before.length);
    assert(await redoBtn.isEnabled(), 'Redo should be enabled after Undo');
    await redoBtn.click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before.length);

    await page.locator('.deck-hint').click();
    await page.keyboard.press('Control+z');
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count, before.length);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before.length);
  });

  await step('title edits and overlay toggles redraw the Program canvas on a static colour source', async () => {
    await tile(page, addedColour).click();
    await page.locator('.cut-btn').click();
    await page.waitForTimeout(350);
    // Stop before the right edge of the panel: the bold template pulses its accent strip there.
    const region = [0.055, 0.66, 0.405, 0.9];
    const solidA = await canvasStats(page, PROGRAM, [0.3, 0.05, 0.7, 0.35]);
    await page.waitForTimeout(220);
    const solidB = await canvasStats(page, PROGRAM, [0.3, 0.05, 0.7, 0.35]);
    assert(solidA.hash === solidB.hash && solidA.avg > 5, 'Colour source should paint a steady solid frame');

    await page.waitForTimeout(700);
    const baseA = await canvasStats(page, PROGRAM, region);
    await page.waitForTimeout(180);
    const baseB = await canvasStats(page, PROGRAM, region);
    assert(baseA.hash === baseB.hash, 'Lower third should settle after its entrance');

    await tile(page, 'Lower Third').dblclick();
    const headline = page.getByLabel('Headline', { exact: true });
    await headline.waitFor({ state: 'visible' });
    assert((await headline.inputValue()) === 'Maya Chen', 'Lower third editor should show the seeded headline');
    await headline.fill('Browser QA Anchor');
    await page.waitForTimeout(300);
    const edited = await canvasStats(page, PROGRAM, region);
    assert(edited.hash !== baseA.hash, 'Program canvas did not change after editing the title');

    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await page.waitForTimeout(300);
    assert((await headline.inputValue()) === 'Maya Chen', 'Undo should restore the title text');
    const undone = await canvasStats(page, PROGRAM, region);
    assert(undone.hash === baseA.hash, 'Undo did not restore the title pixels');
    await page.getByRole('button', { name: 'Redo last undone edit' }).click();
    await page.waitForTimeout(300);
    assert((await headline.inputValue()) === 'Browser QA Anchor', 'Redo should reapply the title text');
    const redone = await canvasStats(page, PROGRAM, region);
    assert(redone.hash === edited.hash, 'Redo did not restore the edited title pixels');

    const slot = page.locator('.ovr-slot').first();
    await slot.locator('.ovr-main').click();
    await page.waitForTimeout(320);
    assert(!(await slot.evaluate((el) => el.classList.contains('is-active'))), 'Overlay slot should turn off');
    const hidden = await canvasStats(page, PROGRAM, region);
    assert(hidden.hash !== edited.hash, 'Hiding Overlay 1 did not change the Program canvas');
    await slot.locator('.ovr-main').click();
    await page.waitForTimeout(900);
    assert(await slot.evaluate((el) => el.classList.contains('is-active')), 'Overlay slot should turn back on');
    const shown = await canvasStats(page, PROGRAM, region);
    assert(shown.hash === edited.hash, 'Showing Overlay 1 did not restore the title');
  });

  await step('undo and redo keep live Program and overlay on/off state', async () => {
    // Live Cut, a recorded transition edit, then another live Cut.
    await tile(page, 'Skyline Live').click();
    await page.locator('.cut-btn').click();
    await page.getByRole('button', { name: 'Fade transition', exact: true }).click();
    await tile(page, 'Studio Wide').click();
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Second Cut should put Studio Wide on Program');

    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await page.waitForTimeout(200);
    const undoBtn = page.getByRole('button', { name: 'Undo last edit' });
    const redoBtn = page.getByRole('button', { name: 'Redo last undone edit' });
    assert((await page.getByRole('button', { name: 'Wipe transition', exact: true }).getAttribute('aria-pressed')) === 'true', 'Undo should restore the previous transition effect');
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Undo of an effect edit must keep the live Program source');
    await redoBtn.click();
    await page.waitForTimeout(200);
    assert((await page.getByRole('button', { name: 'Fade transition', exact: true }).getAttribute('aria-pressed')) === 'true', 'Redo should reapply the transition effect');
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Redo of an effect edit must keep the live Program source');

    // Record a fresh headline edit, hide Overlay 1 (live), then undo and redo the headline edit.
    const slot = page.locator('.ovr-slot').first();
    await tile(page, 'Lower Third').dblclick();
    const headline = page.getByLabel('Headline', { exact: true });
    await headline.waitFor({ state: 'visible' });
    await headline.fill('QA Live Undo');
    await page.waitForTimeout(200);
    await slot.locator('.ovr-main').click();
    assert(!(await slot.evaluate((el) => el.classList.contains('is-active'))), 'Overlay 1 should be hidden before Undo');
    await undoBtn.click();
    await page.waitForTimeout(250);
    assert((await headline.inputValue()) === 'Browser QA Anchor', 'Undo should restore the earlier headline');
    assert(!(await slot.evaluate((el) => el.classList.contains('is-active'))), 'Undo of a headline edit must keep Overlay 1 off');
    await redoBtn.click();
    await page.waitForTimeout(250);
    assert((await headline.inputValue()) === 'QA Live Undo', 'Redo should reapply the headline');
    assert(!(await slot.evaluate((el) => el.classList.contains('is-active'))), 'Redo of a headline edit must keep Overlay 1 off');
    await slot.locator('.ovr-main').click();
    await page.waitForTimeout(250);
    assert(await slot.evaluate((el) => el.classList.contains('is-active')), 'Overlay 1 should show again for later checks');
  });

  await step('input search narrows the deck and digit shortcuts follow the filtered order', async () => {
    const search = page.getByLabel('Find inputs');
    await search.fill('skyline');
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 1);
    assert((await tileNames(page))[0] === 'Skyline Live', 'Search should leave only Skyline Live');
    assert((await page.locator('.input-deck .deck-title .strip-count').innerText()).trim() === '1/12', 'Search count badge should show 1/12');

    const previewBefore = await sourceName(page, 'preview');
    await search.press('1');
    assert((await search.inputValue()) === 'skyline1', 'Typing a digit in the search box should edit the query, not trigger a shortcut');
    assert((await sourceName(page, 'preview')) === previewBefore, 'Digit typed in the search box must not queue a source');
    await search.press('Backspace');
    assert((await tileNames(page)).length === 1, 'Deleting the typed digit should restore the one match');

    await page.locator('.deck-hint').click();
    await page.keyboard.press('1');
    await page.waitForTimeout(180);
    assert((await sourceName(page, 'preview')) === 'Skyline Live', 'Digit 1 should queue the first filtered source');

    await page.getByRole('button', { name: 'Clear input search' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 12);

    await page.locator('.filter-chip', { hasText: 'Scenes' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 2);
    await search.fill('anchor');
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 1);
    assert((await tileNames(page))[0] === 'Anchor + Guest', 'Category and search text should combine');
    await page.getByRole('button', { name: 'Clear input search' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 2);

    await page.locator('.filter-chip', { hasText: 'All' }).click();
    await search.fill('zzzz');
    await page.locator('.deck-empty').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Show all inputs' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 12);
    assert((await search.inputValue()) === '', 'Show all inputs should clear the search');
  });

  await step('mixer pad unmute produces live stereo meter movement', async () => {
    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await channel.waitFor({ state: 'visible' });
    await channel.getByRole('button', { name: 'Unmute Control Room Pad' }).click();
    await page.waitForTimeout(650);
    const levels = await channel.evaluate((el) =>
      Array.from(el.querySelectorAll('.stereo-meter .meter-fill')).map((fill) => {
        const match = /scaleY\(([^)]+)\)/.exec(fill.style.transform || '');
        return match ? Number(match[1]) : 0;
      }),
    );
    assert(levels.length === 2, 'Pad channel should show a stereo meter');
    assert(levels.some((level) => level > 0.015), `Pad meter should move after unmute (levels ${levels.join(', ')})`);
  });

  await step('mixer buses, headphone cue and channel processing route levels', async () => {
    const masterMeter = page.locator('.master-card .stereo-meter');
    const busAMeter = page.locator('.mixer-bus-card[data-bus="a"] .stereo-meter');
    const headphoneCard = page.locator('.mixer-headphone-card');
    const headphoneMeter = headphoneCard.locator('.stereo-meter');
    const masterStart = await meterLevels(masterMeter);
    assert(masterStart.some((level) => level > 0.015), `Master meter should move with the pad unmuted (levels ${masterStart.join(', ')})`);

    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    const masterSend = channel.getByRole('button', { name: 'Send Control Room Pad to Master' });
    const busASend = channel.getByRole('button', { name: 'Send Control Room Pad to Bus A' });
    const busBSend = channel.getByRole('button', { name: 'Send Control Room Pad to Bus B' });
    assert((await masterSend.getAttribute('aria-pressed')) === 'true', 'Channels should send to Master by default');
    assert((await busASend.getAttribute('aria-pressed')) === 'false', 'Bus A send should be off by default');
    assert((await busBSend.getAttribute('aria-pressed')) === 'false', 'Bus B send should be off by default');

    await masterSend.click();
    await page.waitForTimeout(2700);
    const masterAfter = await meterLevels(masterMeter);
    assert(masterAfter.every((level) => level < 0.05), `Master meter should fall after the Master send turns off (levels ${masterAfter.join(', ')})`);
    const headAfterMasterOff = await meterLevels(headphoneMeter);
    assert(headAfterMasterOff.every((level) => level < 0.05), `Headphone cue on Master should fall with Master (levels ${headAfterMasterOff.join(', ')})`);

    await busASend.click();
    await page.waitForTimeout(800);
    const busA = await meterLevels(busAMeter);
    assert(busA.some((level) => level > 0.05), `Bus A meter should move after its send opens (levels ${busA.join(', ')})`);
    const headOnMaster = await meterLevels(headphoneMeter);
    assert(headOnMaster.every((level) => level < 0.05), `Headphone cue on Master should stay quiet while Bus A plays (levels ${headOnMaster.join(', ')})`);

    await headphoneCard.getByRole('button', { name: 'Bus A', exact: true }).click();
    await page.waitForTimeout(700);
    const headOnBusA = await meterLevels(headphoneMeter);
    assert(headOnBusA.some((level) => level > 0.05), `Headphone cue on Bus A should move (levels ${headOnBusA.join(', ')})`);

    await setRange(page.getByLabel('Bus A volume', { exact: true }), 0.6);
    await setRange(page.getByLabel('Headphone volume', { exact: true }), 0.7);
    assert((await page.getByLabel('Bus A volume', { exact: true }).inputValue()) === '0.6', 'Bus A volume should be 60%');
    assert((await headphoneCard.getByRole('button', { name: 'Bus A', exact: true }).getAttribute('aria-pressed')) === 'true', 'Headphone cue should stay on Bus A');
    await masterSend.click();
    assert((await masterSend.getAttribute('aria-pressed')) === 'true', 'Master send should turn back on');
    assert((await busASend.getAttribute('aria-pressed')) === 'true', 'Bus A send should stay on');

    await setRange(channel.getByLabel('Control Room Pad gain trim'), 6);
    await setRange(channel.getByLabel('Control Room Pad EQ low'), 3);
    await setRange(channel.getByLabel('Control Room Pad EQ mid'), -2);
    await setRange(channel.getByLabel('Control Room Pad EQ high'), 4.5);
    await channel.getByRole('switch', { name: 'Control Room Pad compressor' }).click();
    await setRange(channel.getByLabel('Control Room Pad compressor threshold'), -30);
    await setRange(channel.getByLabel('Control Room Pad compressor ratio'), 6);
    await channel.getByRole('switch', { name: 'Control Room Pad gate' }).click();
    await setRange(channel.getByLabel('Control Room Pad gate threshold'), -55);
    await setRange(channel.getByLabel('Control Room Pad gate release'), 300);
    const fxText = await channel.innerText();
    assert((await channel.getByLabel('Control Room Pad gain trim').inputValue()) === '6', 'Gain trim should be +6 dB');
    assert(fxText.includes('+6.0 dB') && fxText.includes('+4.5 dB') && fxText.includes('-2.0 dB'), 'EQ and gain trim readouts should show the set values');
    assert((await channel.getByRole('switch', { name: 'Control Room Pad compressor' }).getAttribute('aria-checked')) === 'true', 'Compressor should be on');
    assert((await channel.getByRole('switch', { name: 'Control Room Pad gate' }).getAttribute('aria-checked')) === 'true', 'Gate should be on');
    assert((await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).getAttribute('aria-expanded')) === 'true', 'Channel processing panel should stay open');
    await page.waitForTimeout(500);
    const padAfterFx = await meterLevels(channel);
    assert(padAfterFx.some((level) => level > 0.015), `Pad channel should still pass audio after processing (levels ${padAfterFx.join(', ')})`);
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
  });

  await step('dropping an image file adds a ready image input', async () => {
    const pngBytes = await solidPngBytes(page, '#c8f560');
    const before = (await tileNames(page)).length;
    await dispatchFileDragStart(page, 'Dropped Logo.png', 'image/png', pngBytes);
    assert(await page.locator('.app-shell').evaluate((el) => el.classList.contains('is-dragging')), 'Drag overlay should show while a file is dragged over the window');
    await dispatchFileDrop(page);
    assert(!(await page.locator('.app-shell').evaluate((el) => el.classList.contains('is-dragging'))), 'Drag overlay should hide after drop');
    await waitForTileReady(page, 'Dropped Logo');
    assert((await tileNames(page)).length === before + 1, 'Image drop should add one input');
    await page.waitForTimeout(250);
    const dropped = tile(page, 'Dropped Logo');
    assert(!(await dropped.evaluate((el) => el.classList.contains('has-error'))), 'Dropped image should not show Offline');
  });

  await step('dropping a video file adds a ready input', async () => {
    const webmBytes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext('2d');
      let frame = 0;
      const paint = () => {
        ctx.fillStyle = `hsl(${(frame * 37) % 360}, 65%, 45%)`;
        ctx.fillRect(0, 0, 160, 90);
        frame += 1;
      };
      paint();
      const stream = canvas.captureStream(12);
      const mime = ['video/webm;codecs=vp8', 'video/webm'].find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? '';
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 400_000 } : { videoBitsPerSecond: 400_000 });
      const chunks = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }));
      recorder.start();
      const timer = setInterval(paint, 70);
      await new Promise((resolve) => setTimeout(resolve, 900));
      clearInterval(timer);
      recorder.stop();
      await stopped;
      const blob = new Blob(chunks, { type: 'video/webm' });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    const before = (await tileNames(page)).length;
    await dispatchFileDragStart(page, 'Dropped Clip.webm', 'video/webm', webmBytes);
    await dispatchFileDrop(page);
    await waitForTileReady(page, 'Dropped Clip', 15000);
    assert((await tileNames(page)).length === before + 1, 'Video drop should add one input');
  });

  await step('video Playback card controls Loop and speed', async () => {
    await tile(page, 'Dropped Clip').dblclick();
    const card = page.locator('.insp-card', { hasText: 'PLAYBACK' });
    await card.waitFor({ state: 'visible' });
    const loop = card.getByRole('switch', { name: 'Loop video' });
    assert((await loop.getAttribute('aria-checked')) === 'true', 'Loop video should default to on');
    await loop.click();
    assert((await loop.getAttribute('aria-checked')) === 'false', 'Loop video switch should turn off');
    await card.getByRole('button', { name: '1.5×', exact: true }).click();
    await page.waitForTimeout(120);
    assert((await card.locator('.insp-badge').innerText()).trim() === '1.50×', 'Playback badge should show 1.50×');
    assert((await card.getByLabel('Playback speed', { exact: true }).inputValue()) === '1.5', 'Playback speed slider should be 1.5');
    assert((await card.getByRole('button', { name: '1.5×', exact: true }).getAttribute('aria-pressed')) === 'true', '1.5× speed preset should be active');
  });

  await step('undo restores a removed media input from the local asset store', async () => {
    await page.getByRole('button', { name: 'Remove input' }).click();
    await page.waitForFunction(() => !document.querySelector('.input-tile[aria-label^="Dropped Clip."]'));
    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await waitForTileReady(page, 'Dropped Clip', 12000);
    await tile(page, 'Dropped Clip').dblclick();
    const card = page.locator('.insp-card', { hasText: 'PLAYBACK' });
    await card.waitFor({ state: 'visible' });
    assert((await card.getByRole('switch', { name: 'Loop video' }).getAttribute('aria-checked')) === 'false', 'Restored clip should keep Loop off');
    assert((await card.getByLabel('Playback speed', { exact: true }).inputValue()) === '1.5', 'Restored clip should keep its speed');
  });

  await step('recording captures Program, downloads a file and lists it in Recordings', async () => {
    const before = await tileNames(page);
    await page.locator('.rec-action').click();
    await page.waitForFunction(() => document.querySelector('.rec-action')?.classList.contains('is-recording'));
    await page.waitForSelector('.monitor-program .screen-chip.is-rec', { timeout: 5000 });
    await page.waitForTimeout(1700);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      page.locator('.rec-action').click(),
    ]);
    const filename = download.suggestedFilename();
    assert(/\.(webm|mp4)$/i.test(filename), `Unexpected recording filename: ${filename}`);
    const downloadPath = path.join(tmpDir, 'recording-download');
    await download.saveAs(downloadPath);
    assert(statSync(downloadPath).size > 500, 'Recording download is unexpectedly small');
    await page.waitForFunction(() => !document.querySelector('.rec-action')?.classList.contains('is-recording'));

    await page.getByRole('button', { name: 'Open recordings library' }).click();
    await page.getByRole('dialog', { name: 'Recordings' }).waitFor({ state: 'visible' });
    assert((await page.locator('.rec-row').count()) >= 1, 'Recordings library should list the new clip');
    await page.getByRole('button', { name: 'Close dialog' }).click();
    assert((await tileNames(page)).length === before.length, 'Recording should not add studio inputs');
  });

  await step('Output 2 window shows Program by default and switches its source', async () => {
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      page.locator('.app-footer button', { hasText: 'Output 2' }).click(),
    ]);
    await popup.waitForSelector('#lumacast-out2');
    await popup.waitForFunction(
      () => {
        const canvas = document.getElementById('lumacast-out2');
        return canvas instanceof HTMLCanvasElement && canvas.width >= 640 && canvas.height >= 360;
      },
      undefined,
      { timeout: 8000 },
    );
    await popup.waitForTimeout(600);
    const select = popup.locator('#lumacast-out2-source');
    assert((await select.inputValue()) === 'program', 'Output 2 should start on Program');
    const options = await select.locator('option').allTextContents();
    assert(options[0] === 'Program' && options[1] === 'Preview' && options.length >= 4, `Output 2 source list mismatch: ${options.join(', ')}`);
    const programFrame = await canvasStats(popup, '#lumacast-out2');
    assert(programFrame && programFrame.width === 1280 && programFrame.height === 720, `Output 2 canvas should use the project format, saw ${programFrame?.width}x${programFrame?.height}`);
    assert(programFrame.avg > 6 && programFrame.nonBlack > 0.15, `Output 2 Program frame looks blank (avg ${programFrame?.avg})`);

    await select.selectOption('preview');
    await popup.waitForTimeout(650);
    assert((await select.inputValue()) === 'preview', 'Output 2 select should show Preview');
    const previewFrame = await canvasStats(popup, '#lumacast-out2');
    assert(previewFrame && previewFrame.avg > 6, `Output 2 Preview frame looks blank (avg ${previewFrame?.avg})`);
    assert(previewFrame.hash !== programFrame.hash, 'Output 2 should change when the source changes from Program to Preview');
    await popup.close();
    await page.waitForTimeout(150);
  });

  let savedPath = '';
  let savedCount = 0;
  await step('Save downloads a lumacast v1 interchange file with earlier-build fields', async () => {
    await page.locator('input[aria-label="Production name"]').fill('Browser QA Show');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.header-actions button', { hasText: 'Save' }).click(),
    ]);
    assert(download.suggestedFilename() === 'browser-qa-show.lumacast.json', `Unexpected save filename: ${download.suggestedFilename()}`);
    savedPath = path.join(tmpDir, 'browser-qa.lumacast.json');
    await download.saveAs(savedPath);
    const file = JSON.parse(readFileSync(savedPath, 'utf8'));
    assert(file.format === 'lumacast' && file.version === 1, 'Saved file should be lumacast version 1');
    const project = file.project;
    assert(project.name === 'Browser QA Show', 'Saved project name mismatch');
    assert(project.settings.width === 1280 && project.settings.height === 720 && project.settings.fps === 30, 'Saved settings mismatch');
    assert(project.settings.transitionMs === 700 && project.transitionDurationMs === 700, 'Saved transition timing is missing');
    assert(Array.isArray(project.overlays) && project.overlays[0]?.inputId === 'title-lower' && project.overlays[0]?.active === true, 'Overlays should export as { id, inputId, active }');
    assert(Array.isArray(project.scenes) && project.scenes.length === 2, 'Scenes should export in the scenes list');
    const pipScene = project.scenes.find((scene) => scene.id === 'scene-pip');
    assert(pipScene && pipScene.layers.map((layer) => layer.preset).join(',') === 'full,pip-tr', 'Scene layer presets should use earlier-build names');
    const pipSceneInput = project.inputs.find((input) => input.id === 'scene-pip');
    assert(pipSceneInput?.type === 'scene' && pipSceneInput.sceneId === 'scene-pip', 'Scene inputs should carry sceneId');
    const clip = project.inputs.find((input) => input.name === 'Dropped Clip');
    assert(clip && clip.type === 'video' && clip.loop === false && clip.playbackRate === 1.5 && clip.assetId, 'Saved video should keep loop, speed and assetId');
    assert(project.inputs.some((input) => input.name === 'Dropped Logo' && input.type === 'image'), 'Saved image input missing');
    assert(!JSON.stringify(project.inputs).match(/loadError|loading|replayNonce|assetUrl/), 'Saved inputs should not contain runtime-only fields');
    const padInput = project.inputs.find((input) => input.name === 'Control Room Pad');
    assert(padInput && padInput.audio, 'Saved pad should keep its channel audio settings');
    assert(
      padInput.audio.gainDb === 6 && padInput.audio.eq.low === 3 && padInput.audio.eq.mid === -2 && padInput.audio.eq.high === 4.5,
      `Saved pad gain/EQ mismatch: ${JSON.stringify(padInput.audio)}`,
    );
    assert(
      padInput.audio.compressor.enabled === true && padInput.audio.compressor.threshold === -30 && padInput.audio.compressor.ratio === 6,
      'Saved pad compressor mismatch',
    );
    assert(padInput.audio.gate.enabled === true && padInput.audio.gate.threshold === -55 && padInput.audio.gate.releaseMs === 300, 'Saved pad gate mismatch');
    assert(
      padInput.audio.routing.master === true && padInput.audio.routing.a === true && padInput.audio.routing.b === false,
      `Saved pad bus sends mismatch: ${JSON.stringify(padInput.audio.routing)}`,
    );
    assert(
      project.settings.audioBuses &&
        project.settings.audioBuses.aVolume === 0.6 &&
        project.settings.audioBuses.bVolume === 0.82 &&
        project.settings.audioBuses.headphoneVolume === 0.7 &&
        project.settings.audioBuses.headphoneCue === 'a',
      `Saved bus/headphone settings mismatch: ${JSON.stringify(project.settings.audioBuses)}`,
    );
    assert(project.settings.output2 && project.settings.output2.source === 'preview', 'Saved project should keep Output 2 on Preview');
    savedCount = project.inputs.length;
  });

  await step('Open restores the saved project, clears history and rehydrates dropped media', async () => {
    const extras = (await tileNames(page)).length;
    await page.locator('.footer-add').click();
    await page.locator('.add-card', { hasText: 'Colour' }).first().click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, extras);
    assert((await tileNames(page)).some((name) => name.startsWith('Colour 2')), 'Second colour input should be added before reopening');

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.header-actions button', { hasText: 'Open' }).click(),
    ]);
    await chooser.setFiles(savedPath);
    await page.waitForFunction(
      (count) => document.querySelectorAll('.input-tile').length === count && document.querySelector('input[aria-label="Production name"]')?.value === 'Browser QA Show',
      savedCount,
      { timeout: 12000 },
    );
    await waitForTileReady(page, 'Dropped Clip');
    await waitForTileReady(page, 'Dropped Logo');
    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const restored = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await restored.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    assert((await restored.getByLabel('Control Room Pad gain trim').inputValue()) === '6', 'Reopened project should restore the gain trim');
    assert((await restored.getByLabel('Control Room Pad EQ high').inputValue()) === '4.5', 'Reopened project should restore EQ high');
    assert((await restored.getByRole('button', { name: 'Send Control Room Pad to Master' }).getAttribute('aria-pressed')) === 'true', 'Reopened project should restore the Master send');
    assert((await restored.getByRole('button', { name: 'Send Control Room Pad to Bus A' }).getAttribute('aria-pressed')) === 'true', 'Reopened project should restore the Bus A send');
    assert((await restored.getByRole('button', { name: 'Send Control Room Pad to Bus B' }).getAttribute('aria-pressed')) === 'false', 'Reopened project should keep the Bus B send off');
    assert((await restored.getByRole('switch', { name: 'Control Room Pad compressor' }).getAttribute('aria-checked')) === 'true', 'Reopened project should restore the compressor switch');
    assert((await restored.getByRole('switch', { name: 'Control Room Pad gate' }).getAttribute('aria-checked')) === 'true', 'Reopened project should restore the gate switch');
    assert((await restored.getByLabel('Control Room Pad compressor ratio').inputValue()) === '6', 'Reopened project should restore the compressor ratio');
    assert((await restored.getByLabel('Control Room Pad gate release').inputValue()) === '300', 'Reopened project should restore the gate release');
    assert((await page.getByLabel('Bus A volume', { exact: true }).inputValue()) === '0.6', 'Reopened project should restore Bus A volume');
    assert((await page.locator('.mixer-headphone-card').getByRole('button', { name: 'Bus A', exact: true }).getAttribute('aria-pressed')) === 'true', 'Reopened project should restore the headphone cue');
    await restored.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    assert(!(await tileNames(page)).some((name) => name.startsWith('Colour 2')), 'Reopened project should drop the unsaved colour');
    assert(!(await page.getByRole('button', { name: 'Undo last edit' }).isEnabled()), 'Undo should be disabled after opening a project');
    assert(!(await page.getByRole('button', { name: 'Redo last undone edit' }).isEnabled()), 'Redo should be disabled after opening a project');
  });

  await step('replay buffer arms, creates a clip and takes it live', async () => {
    await page.locator('[role="tab"]', { hasText: 'Replay' }).click();
    await page.getByRole('button', { name: 'Arm buffer' }).click();
    await page.waitForFunction(
      () => {
        const text = document.querySelector('.replay-buffer-meta .mono')?.textContent ?? '';
        const frames = Number.parseInt(text, 10);
        return Number.isFinite(frames) && frames >= 8;
      },
      undefined,
      { timeout: 12000 },
    );
    await page.waitForFunction(
      () => {
        const button = document.querySelector('.preset-buttons button');
        return button instanceof HTMLButtonElement && !button.disabled;
      },
      undefined,
      { timeout: 6000 },
    );
    await page.locator('.preset-buttons button').first().click();
    await page.waitForSelector('.replay-event');
    assert((await page.locator('.replay-event').count()) >= 1, 'Replay clip should appear in the event list');
    const replayTile = page.locator('.input-tile[aria-label^="Replay"]').first();
    assert((await replayTile.count()) === 1, 'Replay clip should add an input tile');
    const replayName = (await replayTile.locator('.tile-name').innerText()).trim();
    await page.locator('.replay-event').first().getByRole('button', { name: 'Take live' }).click();
    await page.waitForTimeout(1000);
    assert((await sourceName(page, 'program')) === replayName, 'Take live should put the replay clip on Program');
    const replayStats = await canvasStats(page, PROGRAM);
    assert(replayStats && replayStats.avg > 4, 'Replay clip should render Program frames');
  });

  await step('Production settings change the compositor format and header pills', async () => {
    await page.locator('.header-actions button', { hasText: 'Settings' }).click();
    const dialog = page.getByRole('dialog', { name: 'Production settings' });
    await dialog.waitFor({ state: 'visible' });
    await dialog.getByRole('button', { name: /1920 × 1080/ }).click();
    await page.waitForFunction(() => document.querySelector('.header-center')?.textContent?.includes('1920 × 1080'));
    await dialog.getByRole('button', { name: /60 fps/ }).click();
    await page.waitForFunction(() => document.querySelector('.header-center')?.textContent?.includes('60 fps'));
    await page.waitForTimeout(300);
    const wideProgram = await canvasStats(page, PROGRAM);
    assert(wideProgram && wideProgram.width === 1920 && wideProgram.height === 1080, `Program canvas should be 1920x1080, saw ${wideProgram?.width}x${wideProgram?.height}`);
    await dialog.getByRole('button', { name: /1280 × 720/ }).click();
    await dialog.getByRole('button', { name: /30 fps/ }).click();
    await page.waitForFunction(() => {
      const text = document.querySelector('.header-center')?.textContent ?? '';
      return text.includes('1280 × 720') && text.includes('30 fps');
    });
    await dialog.getByRole('button', { name: 'Done' }).click();
    await dialog.waitFor({ state: 'hidden' });
  });

  await step('Output 2 window restores its saved source and can show an input', async () => {
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      page.locator('.app-footer button', { hasText: 'Output 2' }).click(),
    ]);
    await popup.waitForSelector('#lumacast-out2');
    await popup.waitForFunction(
      () => {
        const canvas = document.getElementById('lumacast-out2');
        return canvas instanceof HTMLCanvasElement && canvas.width >= 640;
      },
      undefined,
      { timeout: 8000 },
    );
    await popup.waitForTimeout(400);
    const select = popup.locator('#lumacast-out2-source');
    assert((await select.inputValue()) === 'preview', 'Output 2 should restore the saved Preview source');
    const previewFrame = await canvasStats(popup, '#lumacast-out2');
    assert(previewFrame && previewFrame.avg > 5, 'Output 2 Preview frame should not be blank');
    await select.selectOption('input:demo-bars');
    await popup.waitForTimeout(650);
    assert((await select.inputValue()) === 'input:demo-bars', 'Output 2 select should show the chosen input');
    const inputFrame = await canvasStats(popup, '#lumacast-out2');
    assert(inputFrame && inputFrame.avg > 5, `Output 2 input frame should not be blank (avg ${inputFrame?.avg})`);
    assert(inputFrame.hash !== previewFrame.hash, 'Output 2 should change when it switches to an input');
    await popup.close();
    await page.waitForTimeout(150);
  });

  await step('Multiview pages, auto-advance, tallies and pop-out work above 16 inputs', async () => {
    // Grow the deck from 15 to 17 inputs so Multiview must use two fixed 4x4 pages.
    for (let i = 0; i < 2; i += 1) {
      const before = (await tileNames(page)).length;
      await page.locator('.footer-add').click();
      await page.getByRole('dialog', { name: 'Add an input' }).waitFor({ state: 'visible' });
      await page.locator('.add-card', { hasText: 'Colour' }).first().click();
      await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before);
      assert((await page.getByRole('dialog').count()) === 0, 'Add Input dialog should close after adding a colour');
    }
    assert((await tileNames(page)).length === 17, `Expected 17 inputs before Multiview, saw ${(await tileNames(page)).length}`);

    await tile(page, 'Studio Wide').click();
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Studio Wide should be on Program before opening Multiview');
    await tile(page, 'Test Bars').click();
    assert((await sourceName(page, 'preview')) === 'Test Bars', 'Test Bars should be queued in Preview before opening Multiview');

    await page.getByRole('button', { name: 'Multiview', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Multiview' });
    await dialog.waitFor({ state: 'visible' });
    const gridSelector = '.multiview-view canvas[aria-label="Multiview grid"]';
    await page.waitForTimeout(600);
    const gridStats = await canvasStats(page, gridSelector);
    assert(gridStats && gridStats.width === 1600 && gridStats.height === 900, `Multiview canvas should be 1600x900, saw ${gridStats?.width}x${gridStats?.height}`);
    assert(gridStats.avg > 5 && gridStats.nonBlack > 0.2, `Multiview canvas looks blank (avg ${gridStats?.avg})`);

    // Above 16 inputs the grid stays 4x4: cell 0 is x=46..414, y=18..225. Sample top borders of cells.
    const cellTop = (col, row) => [46 + col * 380 + 184, 18 + row * 219 + 2];
    const tally = await canvasPixels(page, gridSelector, [
      cellTop(0, 0), // Studio Wide on Program
      cellTop(3, 0), // Test Bars in Preview
      cellTop(1, 1), // Lower Third with active Overlay 1
      cellTop(0, 1), // Show Countdown, plain input
    ]);
    assert(tally, 'Multiview canvas pixels could not be read');
    const [pr, pg, pb] = tally[0];
    assert(pg > pr + 80 && pg > pb + 40, `Program cell border should be green, saw rgb(${tally[0].slice(0, 3).join(', ')})`);
    const [yR, yG, yB] = tally[1];
    assert(yR > 220 && yG > 120 && yG < 215 && yB < 110, `Preview cell border should be amber, saw rgb(${tally[1].slice(0, 3).join(', ')})`);
    const [oR, oG, oB] = tally[2];
    assert(oR > 160 && oG > 220 && oB < 130, `Overlay cell border should be lime, saw rgb(${tally[2].slice(0, 3).join(', ')})`);
    const [nR, nG, nB] = tally[3];
    assert(!(nG > nR + 80) && !(nR > 220 && nB < 110), `Plain cell border should be neutral, saw rgb(${tally[3].slice(0, 3).join(', ')})`);

    const pageLabel = dialog.locator('.mv-page-label');
    const prevPage = dialog.getByRole('button', { name: 'Previous multiview page' });
    const nextPage = dialog.getByRole('button', { name: 'Next multiview page' });
    assert((await prevPage.count()) === 1 && (await nextPage.count()) === 1, 'Two pages should show previous and next page buttons');
    assert((await pageLabel.innerText()).trim() === '1 / 2', `Multiview should start on page 1 / 2, saw "${(await pageLabel.innerText()).trim()}"`);

    await nextPage.click();
    await page.waitForFunction(() => document.querySelector('.multiview-view .mv-page-label')?.textContent?.trim() === '2 / 2');
    await page.waitForTimeout(450);
    const pageTwoStats = await canvasStats(page, gridSelector);
    assert(pageTwoStats && pageTwoStats.avg > 4, `Multiview page 2 looks blank (avg ${pageTwoStats?.avg})`);
    assert(pageTwoStats.hash !== gridStats.hash, 'Multiview page 2 should draw a different picture than page 1');
    const pageTwoPixels = await canvasPixels(page, gridSelector, [
      [230, 20], // cell 0 top border
      [230, 120], // cell 0 picture (the 17th input)
      [610, 120], // cell 1 stays empty
    ]);
    assert(pageTwoPixels, 'Multiview page 2 pixels could not be read');
    const [bR, bG, bB] = pageTwoPixels[0];
    assert(
      !(bG > bR + 80) && !(bR > 220 && bB < 110) && !(bR > 160 && bG > 220 && bB < 130),
      `Page 2 cell 0 should have a neutral border, saw rgb(${pageTwoPixels[0].slice(0, 3).join(', ')})`,
    );
    const fillSum = pageTwoPixels[1][0] + pageTwoPixels[1][1] + pageTwoPixels[1][2];
    assert(fillSum > 45, `Page 2 cell 0 should show the 17th input, saw rgb(${pageTwoPixels[1].slice(0, 3).join(', ')})`);
    const emptySum = pageTwoPixels[2][0] + pageTwoPixels[2][1] + pageTwoPixels[2][2];
    assert(emptySum < 70, `Page 2 cell 1 should stay empty, saw rgb(${pageTwoPixels[2].slice(0, 3).join(', ')})`);

    await prevPage.click();
    await page.waitForFunction(() => document.querySelector('.multiview-view .mv-page-label')?.textContent?.trim() === '1 / 2');
    // A manual page change restarts the 9-second auto-advance timer.
    await page.waitForTimeout(1000);
    assert((await pageLabel.innerText()).trim() === '1 / 2', 'Multiview should stay on the chosen page before the auto-advance delay');
    await page.waitForFunction(() => document.querySelector('.multiview-view .mv-page-label')?.textContent?.trim() === '2 / 2', undefined, {
      timeout: 15000,
    });

    const [mvPopup] = await Promise.all([
      context.waitForEvent('page'),
      dialog.getByRole('button', { name: /Pop out/ }).click(),
    ]);
    await mvPopup.waitForSelector('#lumacast-multiview');
    await mvPopup.waitForFunction(
      () => {
        const canvas = document.getElementById('lumacast-multiview');
        return canvas instanceof HTMLCanvasElement && canvas.width === 1600 && canvas.height === 900;
      },
      undefined,
      { timeout: 8000 },
    );
    await mvPopup.waitForFunction(() => document.getElementById('lumacast-mv-page')?.textContent?.trim() === 'Page 1 / 2', undefined, {
      timeout: 8000,
    });
    const popupPageOne = await canvasStats(mvPopup, '#lumacast-multiview');
    assert(popupPageOne && popupPageOne.avg > 5 && popupPageOne.nonBlack > 0.2, `Multiview pop-out canvas looks blank (avg ${popupPageOne?.avg})`);
    await mvPopup.waitForFunction(() => document.getElementById('lumacast-mv-page')?.textContent?.trim() === 'Page 2 / 2', undefined, {
      timeout: 15000,
    });
    await mvPopup.waitForTimeout(500);
    const popupPageTwo = await canvasStats(mvPopup, '#lumacast-multiview');
    assert(popupPageTwo && popupPageTwo.avg > 4, `Multiview pop-out page 2 looks blank (avg ${popupPageTwo?.avg})`);
    assert(popupPageTwo.hash !== popupPageOne.hash, 'Multiview pop-out should change its picture when auto-advance moves to page 2');
    const popupPageTwoPixels = await canvasPixels(mvPopup, '#lumacast-multiview', [
      [230, 20],
      [230, 120],
      [610, 120],
    ]);
    assert(popupPageTwoPixels, 'Multiview pop-out page 2 pixels could not be read');
    const [qR, qG, qB] = popupPageTwoPixels[0];
    assert(
      !(qG > qR + 80) && !(qR > 220 && qB < 110) && !(qR > 160 && qG > 220 && qB < 130),
      `Pop-out page 2 cell 0 should have a neutral border, saw rgb(${popupPageTwoPixels[0].slice(0, 3).join(', ')})`,
    );
    assert(
      popupPageTwoPixels[1][0] + popupPageTwoPixels[1][1] + popupPageTwoPixels[1][2] > 45,
      `Pop-out page 2 cell 0 should show the 17th input, saw rgb(${popupPageTwoPixels[1].slice(0, 3).join(', ')})`,
    );
    assert(
      popupPageTwoPixels[2][0] + popupPageTwoPixels[2][1] + popupPageTwoPixels[2][2] < 70,
      `Pop-out page 2 cell 1 should stay empty, saw rgb(${popupPageTwoPixels[2].slice(0, 3).join(', ')})`,
    );
    await mvPopup.close();
    await page.waitForTimeout(150);

    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  });

  await step('undo restores a removed audio channel with live level and saved processing', async () => {
    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await channel.waitFor({ state: 'visible' });
    await page.waitForTimeout(500);
    const before = await meterLevels(channel);
    assert(before.some((level) => level > 0.015), `Pad should meter before removal (levels ${before.join(', ')})`);

    await tile(page, 'Control Room Pad').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Remove input' }).click();
    await page.waitForFunction(() =>
      !Array.from(document.querySelectorAll('.mix-channel-title')).some((el) => el.textContent?.includes('Control Room Pad')),
    );
    await page.getByRole('button', { name: 'Undo last edit' }).click();
    const restored = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await restored.waitFor({ state: 'visible' });
    await page.waitForTimeout(1100);
    const after = await meterLevels(restored);
    assert(after.some((level) => level > 0.015), `Undo of a removed audio input should restore live meter level (levels ${after.join(', ')})`);
    await restored.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    assert((await restored.getByLabel('Control Room Pad gain trim').inputValue()) === '6', 'Undo should restore channel processing');
    await restored.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
  });

  await step('pad gain trim attenuates and the noise gate closes and reopens', async () => {
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    const compressor = channel.getByRole('switch', { name: 'Control Room Pad compressor' });
    const gate = channel.getByRole('switch', { name: 'Control Room Pad gate' });
    assert((await compressor.getAttribute('aria-checked')) === 'true', 'Pad compressor should be on before this check');
    assert((await gate.getAttribute('aria-checked')) === 'true', 'Pad gate should be on before this check');

    // Turn off dynamics first so the meter shows the gain trim alone.
    await compressor.click();
    await gate.click();
    const trim = channel.getByLabel('Control Room Pad gain trim');
    await setRange(trim, 6);
    await page.waitForTimeout(800);
    const loud = await meterLevels(channel);
    assert(loud.some((level) => level > 0.05), `Pad at +6 dB gain trim should meter clearly (levels ${loud.join(', ')})`);

    await setRange(trim, -24);
    await page.waitForTimeout(1400);
    const quiet = await meterLevels(channel);
    assert(
      Math.max(...quiet) < Math.max(...loud) * 0.55,
      `Gain trim at -24 dB should attenuate the pad meter (loud ${loud.join(', ')}, quiet ${quiet.join(', ')})`,
    );
    assert(Math.min(...quiet) >= 0.0119, `Attenuated meter should stay above the display floor (levels ${quiet.join(', ')})`);

    await setRange(trim, 6);
    await page.waitForTimeout(800);
    const restored = await meterLevels(channel);
    assert(
      Math.max(...restored) > Math.max(...quiet) * 2,
      `Gain trim back at +6 dB should raise the pad meter (quiet ${quiet.join(', ')}, restored ${restored.join(', ')})`,
    );

    // Noise gate: open at -70 dB, closed at 0 dB, then open again.
    await gate.click();
    await setRange(channel.getByLabel('Control Room Pad gate threshold'), -70);
    await setRange(channel.getByLabel('Control Room Pad gate release'), 300);
    assert((await gate.getAttribute('aria-checked')) === 'true', 'Gate should be on for the gate check');
    assert(
      (await channel.innerText()).includes('300 ms'),
      'Gate release readout should show 300 ms',
    );
    await page.waitForTimeout(800);
    const gateOpen = await meterLevels(channel);
    assert(gateOpen.some((level) => level > 0.05), `Gate open at -70 dB should pass the pad (levels ${gateOpen.join(', ')})`);

    await setRange(channel.getByLabel('Control Room Pad gate threshold'), 0);
    assert((await channel.getByLabel('Control Room Pad gate threshold').inputValue()) === '0', 'Gate threshold should be 0 dB');
    await page.waitForTimeout(2000);
    const gateClosed = await meterLevels(channel);
    assert(gateClosed.every((level) => level < 0.04), `Gate at 0 dB should close the pad (levels ${gateClosed.join(', ')})`);

    await setRange(channel.getByLabel('Control Room Pad gate threshold'), -70);
    await page.waitForTimeout(900);
    const gateReopened = await meterLevels(channel);
    assert(gateReopened.some((level) => level > 0.05), `Gate back at -70 dB should reopen the pad (levels ${gateReopened.join(', ')})`);
    assert(
      gateReopened.some((level) => level > Math.max(...gateClosed) * 2.5),
      `Gate reopen should raise the meter well above the closed level (closed ${gateClosed.join(', ')}, open ${gateReopened.join(', ')})`,
    );
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
  });

  await step('Open reads an earlier-main interchange file with scenes, virtual demo, chroma and title fields', async () => {
    const earlier = {
      format: 'lumacast',
      version: 1,
      project: {
        id: 'project-earlier',
        name: 'Earlier Import',
        inputs: [
          { id: 'demo-virtual', name: 'Virtual Set', type: 'demo', demoKind: 'virtual', volume: 1, muted: false, solo: false, hasAudio: false, createdAt: 1 },
          {
            id: 'title-main', name: 'Main Lower Third', type: 'title', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1,
            title: { kind: 'lower', style: 'glass', heading: 'From Main', subheading: 'LIVE', home: 'HOME', away: 'AWAY', homeScore: 0, awayScore: 0, accent: '#c8f560' },
          },
          { id: 'scene-main', name: 'Main Scene', type: 'scene', sceneId: 'scene-main', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1 },
        ],
        scenes: [
          {
            id: 'scene-main', name: 'Main Scene', createdAt: 1,
            layers: [
              { id: 'l1', inputId: 'demo-virtual', preset: 'pip-br', x: 0.66, y: 0.64, width: 0.31, height: 0.31, opacity: 1 },
              { id: 'l2', inputId: 'title-main', preset: 'lower-third', x: 0.06, y: 0.68, width: 0.62, height: 0.22, opacity: 1 },
            ],
          },
        ],
        overlays: [
          { id: 'overlay-1', inputId: 'title-main', active: true },
          { id: 'overlay-2', inputId: null, active: false },
          { id: 'overlay-3', inputId: null, active: false },
          { id: 'overlay-4', inputId: null, active: false },
        ],
        previewId: 'scene-main',
        programId: 'scene-main',
        settings: { width: 1920, height: 1080, fps: 25, transitionMs: 900, masterVolume: 0.7, autoFollow: true },
      },
    };
    const fixturePath = path.join(tmpDir, 'earlier-main.lumacast.json');
    writeFileSync(fixturePath, JSON.stringify(earlier, null, 2));

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.header-actions button', { hasText: 'Open' }).click(),
    ]);
    await chooser.setFiles(fixturePath);
    await page.waitForFunction(
      () => document.querySelector('input[aria-label="Production name"]')?.value === 'Earlier Import',
      undefined,
      { timeout: 12000 },
    );
    assert((await tileNames(page)).join('|') === 'Virtual Set|Main Lower Third|Main Scene', `Imported tiles were ${(await tileNames(page)).join(', ')}`);
    assert((await sourceName(page, 'program')) === 'Main Scene', 'Imported scene should be on Program');
    assert((await page.locator('.app-header').innerText()).includes('1920 × 1080'), 'Header should show the imported size');
    assert((await page.locator('.app-header').innerText()).includes('25 fps'), 'Header should show the imported frame rate');
    await page.waitForTimeout(900);
    const pipLayer = await canvasStats(page, PROGRAM, [0.67, 0.65, 0.96, 0.95]);
    assert(pipLayer && pipLayer.avg > 8 && pipLayer.nonBlack > 0.4, 'Imported scene should render the pip-br virtual demo layer');
    const wholeProgram = await canvasStats(page, PROGRAM);
    assert(wholeProgram && wholeProgram.nonBlack > 0.04, 'Imported scene Program canvas should not be empty');
    const activeSlots = page.locator('.ovr-slot.is-active');
    assert((await activeSlots.count()) === 1, 'Imported overlay 1 should be active');
    assert((await activeSlots.first().innerText()).includes('Main Lower Third'), 'Active overlay should hold Main Lower Third');

    await tile(page, 'Main Scene').dblclick();
    assert((await page.getByLabel('Layer 1 layout').inputValue()) === 'pip-bottom-right', 'Main pip-br layer should map to pip-bottom-right');
    assert((await page.getByLabel('Layer 2 layout').inputValue()) === 'lower-third', 'Main lower-third layer should stay lower-third');

    await tile(page, 'Main Lower Third').dblclick();
    assert((await page.getByLabel('Headline', { exact: true }).inputValue()) === 'From Main', 'Imported headline mismatch');
    assert((await page.getByLabel('Subheading', { exact: true }).inputValue()) === 'LIVE', 'Imported subheading mismatch');
    assert((await page.getByLabel('Kicker', { exact: true }).inputValue()) === '', 'Earlier files had no kicker, so it should start empty');
  });

  await step('Clean output shows the Program feed and exits with Escape', async () => {
    await page.getByRole('button', { name: 'Output', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Clean program output' });
    await dialog.waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    assert((await dialog.locator('.clean-source').innerText()).trim() === 'Main Scene', 'Clean output should name the Program source');
    const clean = await canvasStats(page, '.clean-canvas', [0.67, 0.65, 0.96, 0.95]);
    assert(clean && clean.avg > 8 && clean.nonBlack > 0.4, 'Clean output canvas should show the Program scene');

    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      dialog.getByRole('button', { name: /Pop out/ }).click(),
    ]);
    await popup.waitForSelector('#lumacast-out');
    await popup.waitForFunction(
      () => {
        const video = document.getElementById('lumacast-out');
        return video instanceof HTMLVideoElement && video.videoWidth > 0;
      },
      undefined,
      { timeout: 10000 },
    );
    await popup.close();

    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  });

  await step('WHIP form rejects an unsupported protocol and reports a server rejection', async () => {
    await page.route('**/whip-smoke', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'text/plain',
        headers: { 'access-control-allow-origin': '*' },
        body: 'ingest unavailable',
      }),
    );
    await page.locator('.stream-action').click();
    const dialog = page.getByRole('dialog', { name: 'Go live' });
    await dialog.waitFor({ state: 'visible' });
    const endpoint = dialog.locator('input[type="url"]');
    await endpoint.fill('ftp://example.com/whip');
    await dialog.getByRole('button', { name: /Go live/ }).click();
    const errorCallout = dialog.locator('.callout.is-error');
    await errorCallout.waitFor({ state: 'visible', timeout: 8000 });
    assert((await errorCallout.innerText()).includes('must use http:// or https://'), 'Unsupported protocol should show a clear validation error');

    await endpoint.fill(`http://127.0.0.1:${port}/whip-smoke`);
    await dialog.getByRole('button', { name: /Go live/ }).click();
    await page.waitForFunction(
      () => document.querySelector('.modal .callout.is-error')?.textContent?.includes('HTTP 500'),
      undefined,
      { timeout: 15000 },
    );
    assert((await errorCallout.innerText()).includes('ingest unavailable'), 'HTTP 500 body detail should be shown');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.unroute('**/whip-smoke');
  });

  await step('removed media is deleted from IndexedDB after it leaves undo/redo history', async () => {
    const keysBefore = await storedAssetKeys(page);
    const pngBytes = await solidPngBytes(page, '#38bdf8');
    await dispatchFileDragStart(page, 'Cleanup Logo.png', 'image/png', pngBytes);
    await dispatchFileDrop(page);
    await waitForTileReady(page, 'Cleanup Logo');

    let addedKeys = [];
    for (let i = 0; i < 40 && addedKeys.length === 0; i += 1) {
      addedKeys = (await storedAssetKeys(page)).filter((key) => !keysBefore.includes(key));
      if (addedKeys.length === 0) await page.waitForTimeout(100);
    }
    assert(addedKeys.length === 1, `Expected one new stored asset key, saw ${addedKeys.length}`);
    const assetKey = addedKeys[0];

    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await page.waitForFunction(() => !document.querySelector('.input-tile[aria-label^="Cleanup Logo."]'));
    assert((await storedAssetKeys(page)).includes(assetKey), 'Undone media should stay in IndexedDB while Redo can restore it');

    // A new edit replaces the redo branch, so the snapshot that holds the media leaves history.
    await page.locator('input[aria-label="Production name"]').fill('Earlier Import Cleanup');
    let deleted = false;
    for (let i = 0; i < 40 && !deleted; i += 1) {
      deleted = !(await storedAssetKeys(page)).includes(assetKey);
      if (!deleted) await page.waitForTimeout(100);
    }
    assert(deleted, 'Removed media should be deleted from IndexedDB once it leaves undo/redo history');
    assert(!(await page.getByRole('button', { name: 'Redo last undone edit' }).isEnabled()), 'Redo should be disabled after the new edit');
  });

  await step('removed media left in history is cleaned from IndexedDB after a reload', async () => {
    const keysBefore = await storedAssetKeys(page);
    const pngBytes = await solidPngBytes(page, '#f472b6');
    await dispatchFileDragStart(page, 'Reload Cleanup.png', 'image/png', pngBytes);
    await dispatchFileDrop(page);
    await waitForTileReady(page, 'Reload Cleanup');

    let addedKeys = [];
    for (let i = 0; i < 40 && addedKeys.length === 0; i += 1) {
      addedKeys = (await storedAssetKeys(page)).filter((key) => !keysBefore.includes(key));
      if (addedKeys.length === 0) await page.waitForTimeout(100);
    }
    assert(addedKeys.length === 1, `Expected one new stored asset key before reload, saw ${addedKeys.length}`);
    const assetKey = addedKeys[0];

    await page.getByRole('button', { name: 'Remove input' }).click();
    await page.waitForFunction(() => !document.querySelector('.input-tile[aria-label^="Reload Cleanup."]'));
    assert((await storedAssetKeys(page)).includes(assetKey), 'Removed media should stay in IndexedDB while Undo can restore it');
    const pendingBefore = (await page.evaluate(() => localStorage.getItem('lumacast-removed-assets'))) ?? '';
    assert(pendingBefore.includes(assetKey), 'Pending cleanup should be saved so a reload can finish it');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell');
    await page.waitForFunction(
      (selector) => {
        const canvas = document.querySelector(selector);
        return canvas instanceof HTMLCanvasElement && canvas.width >= 320 && canvas.height >= 180;
      },
      PROGRAM,
      { timeout: 15000 },
    );
    assert((await page.locator('input[aria-label="Production name"]').inputValue()) === 'Evening Edition', 'Reload should start a fresh session');

    let deleted = false;
    for (let i = 0; i < 40 && !deleted; i += 1) {
      const keys = await storedAssetKeys(page);
      const pendingAfter = (await page.evaluate(() => localStorage.getItem('lumacast-removed-assets'))) ?? '';
      deleted = !keys.includes(assetKey) && !pendingAfter.includes(assetKey);
      if (!deleted) await page.waitForTimeout(100);
    }
    assert(deleted, 'Removed media still awaiting Undo should be deleted after a reload clears history');
    const keysAfter = await storedAssetKeys(page);
    for (const key of keysBefore) {
      assert(keysAfter.includes(key), `Saved project asset ${key} should stay in IndexedDB after reload cleanup`);
    }
  });

  assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);
  assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
  console.log(`\nBrowser smoke passed: ${passed} checks, 0 page errors, 0 console errors.`);
}

let exitCode = 0;
try {
  await main();
} catch (error) {
  exitCode = 1;
  console.error(`\nBrowser smoke failed${failedStep ? ` at "${failedStep}"` : ''}: ${error.message}`);
  if (pageErrors.length > 0) console.error(`Page errors: ${pageErrors.join(' | ')}`);
  if (consoleErrors.length > 0) console.error(`Console errors: ${consoleErrors.join(' | ')}`);
} finally {
  try {
    await browser?.close();
  } catch {
    // Ignore close errors.
  }
  await stopServer();
  try {
    rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
}
process.exit(exitCode);
