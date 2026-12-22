import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const outPrefix = process.argv[3] || '/tmp/orbit';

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
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 240));
});
page.on('pageerror', (err) => errors.push(String(err).slice(0, 240)));
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(10000);

const shot = async (name) => {
  await page.screenshot({ path: `${outPrefix}-${name}.png`, timeout: 150000 });
};
const state = async (label) => {
  const info = await page.evaluate(() => {
    const m = window.__map;
    return {
      zoom: m ? Number(m.getZoom().toFixed(2)) : null,
      center: m ? m.getCenter().toArray().map((v) => Number(v.toFixed(4))) : null,
      pitch: m ? Number(m.getPitch().toFixed(1)) : null,
      bearing: m ? Number(m.getBearing().toFixed(1)) : null,
      loaded: m ? m.loaded() : null,
      styleLoaded: m ? m.isStyleLoaded() : null,
      sourceLoaded: m ? { tz: m.isSourceLoaded('tz'), terrain: m.isSourceLoaded('terrain'), overview: m.isSourceLoaded('overview') } : null,
      loadingHidden: document.getElementById('loading')?.classList.contains('hidden'),
    };
  });
  console.log(label, JSON.stringify(info));
};

await state('INITIAL');
await shot('initial');

// City centre close-up.
await page.evaluate(() => {
  window.__map.jumpTo({ center: [39.283, -6.814], zoom: 15.0, pitch: 62, bearing: -32 });
});
await page.waitForTimeout(9000);
await state('CITY');
await shot('city');

// Try clicking a building near the middle of the screen.
const box = await page.locator('#map').boundingBox();
if (box) {
  const spots = [
    [0.5, 0.6],
    [0.46, 0.55],
    [0.54, 0.58],
    [0.5, 0.68],
    [0.42, 0.62],
    [0.58, 0.64],
  ];
  for (const [fx, fy] of spots) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(900);
    const popup = await page.locator('.maplibregl-popup').count();
    if (popup) {
      console.log('POPUP_AT', fx, fy, await page.locator('.maplibregl-popup').innerText());
      break;
    }
  }
}
await shot('popup');
console.log('ERRORS', JSON.stringify(errors.slice(0, 6)));
await browser.close();
