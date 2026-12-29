#!/usr/bin/env node
// Rendimiento web (NFR-20): LCP de menos de 2,5 s e INP de menos de 200 ms en un móvil de gama
// media. Exporta la web de la edición pública, la sirve comprimida como lo haría un CDN y la abre en
// Chromium con la CPU 4 veces más lenta y una red 4G (9 Mbit/s, 60 ms). Tres cargas en frío; se da
// la mediana.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdtempSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';

/* global window -- el código de page.evaluate corre en el navegador */

const edition = JSON.parse(readFileSync('packages/contracts/src/edition.json', 'utf8'));
const LCP_BUDGET_MS = 2500;
const INP_BUDGET_MS = 200;
const RUNS = 3;
const MOBILE = { viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true };
const NETWORK = {
  offline: false,
  latency: 60,
  downloadThroughput: 9e6 / 8,
  uploadThroughput: 1.5e6 / 8,
};
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

const out = mkdtempSync(join(tmpdir(), 'lumen-web-'));
execFileSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out], {
  cwd: 'apps/mobile',
  stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, LUMEN_PILLARS: edition.public, CI: '1', EXPO_NO_TELEMETRY: '1' },
});

/** Servidor estático con gzip; cualquier ruta desconocida sirve la app (output: single). */
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  let file = join(out, path);
  if (!file.startsWith(out) || !existsSync(file) || statSync(file).isDirectory()) {
    file = join(out, 'index.html');
  }
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'content-encoding': 'gzip',
  });
  res.end(gzipSync(readFileSync(file)));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const lcps = [];
const inps = [];
for (let run = 0; run < RUNS; run++) {
  const context = await browser.newContext(MOBILE);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', NETWORK);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    window.__lcp = 0;
    window.__inp = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__inp = Math.max(window.__inp, entry.duration);
    }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  lcps.push(await page.evaluate(() => window.__lcp));
  // Interacción: pulsar el primer botón de la pantalla de bienvenida.
  await page.getByRole('button').first().click();
  await page.waitForTimeout(1000);
  inps.push(await page.evaluate(() => window.__inp));
  await context.close();
}
await browser.close();
server.close();

const median = (values) =>
  Math.round([...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]);
const lcp = median(lcps);
const inp = median(inps);
console.log(
  `LCP ${lcp} ms (objetivo < ${LCP_BUDGET_MS}) · INP ${inp} ms (objetivo < ${INP_BUDGET_MS})`,
);
if (lcp >= LCP_BUDGET_MS || inp >= INP_BUDGET_MS) process.exit(1);
