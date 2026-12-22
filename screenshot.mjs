import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const out = process.argv[3] || '/tmp/shot.png';
const waitMs = Number(process.argv[4] || 9000);

const browser = await chromium.launch({
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-dev-shm-usage',
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (msg) => {
  if (msg.type() === 'error' || msg.type() === 'warning') console.log(`[${msg.type()}]`, msg.text().slice(0, 300));
});
page.on('pageerror', (err) => console.log('[pageerror]', String(err).slice(0, 300)));
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(waitMs);
const info = await page.evaluate(() => {
  const m = window.__map;
  if (!m) return { map: false };
  const c = m.getCanvas();
  return {
    map: true,
    loaded: m.loaded(),
    zoom: m.getZoom(),
    center: m.getCenter(),
    styleLoaded: m.isStyleLoaded(),
    canvas: [c.width, c.height],
  };
});
console.log('INFO', JSON.stringify(info));
await page.screenshot({ path: out });
await browser.close();
