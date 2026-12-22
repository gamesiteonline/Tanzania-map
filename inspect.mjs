import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const outPrefix = process.argv[3] || '/tmp/view';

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
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 200));
});
page.on('pageerror', (err) => errors.push(String(err).slice(0, 200)));
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(9000);

await page.getByRole('button', { name: 'City Centre' }).click();
await page.waitForTimeout(11000);
await page.screenshot({ path: `${outPrefix}-city.png` });

const state1 = await page.evaluate(() => {
  const m = window.__map;
  const c = m.getCanvas();
  const p = new (m.constructor.prototype.constructor === Object ? Object : Object)();
  return {
    zoom: m.getZoom(),
    center: m.getCenter(),
    loaded: m.loaded(),
    styleLoaded: m.isStyleLoaded(),
    tiles: m.areTilesLoaded(),
    canvas: [c.width, c.height],
  };
});
console.log('STATE_CITY', JSON.stringify(state1));

// Try clicking a few spots near the centre until a popup appears.
const box = await page.locator('#map').boundingBox();
if (box) {
  const spots = [
    [0.5, 0.55],
    [0.45, 0.5],
    [0.55, 0.5],
    [0.5, 0.65],
    [0.4, 0.6],
  ];
  for (const [fx, fy] of spots) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(700);
    const popup = await page.locator('.maplibregl-popup').count();
    if (popup) {
      console.log('POPUP_AT', fx, fy);
      break;
    }
  }
}
await page.screenshot({ path: `${outPrefix}-popup.png` });
console.log('ERRORS', JSON.stringify(errors.slice(0, 5)));
await browser.close();
