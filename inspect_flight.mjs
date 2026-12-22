import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const outPrefix = process.argv[3] || '/tmp/flight';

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
await page.waitForTimeout(9000);

const shot = async (name) => {
  await page.screenshot({ path: `${outPrefix}-${name}.png`, timeout: 150000 });
};
const state = async (label) => {
  const info = await page.evaluate(() => {
    const f = window.__flight;
    const m = window.__map;
    return {
      flight: f ? f.getState() : null,
      zoom: m ? Number(m.getZoom().toFixed(2)) : null,
      pitch: m ? Number(m.getPitch().toFixed(1)) : null,
      bearing: m ? Number(m.getBearing().toFixed(1)) : null,
      loaded: m ? m.loaded() : null,
      styleLoaded: m ? m.isStyleLoaded() : null,
      tilesLoaded: m ? m.areTilesLoaded() : null,
      sourceLoaded: m ? { tz: m.isSourceLoaded('tz'), terrain: m.isSourceLoaded('terrain'), overview: m.isSourceLoaded('overview') } : null,
      bodyClass: document.body.className,
      loadingHidden: document.getElementById('loading')?.classList.contains('hidden'),
    };
  });
  console.log(label, JSON.stringify(info));
};

await page.evaluate(() => (document.getElementById('plane-toggle')).click());
await page.waitForTimeout(8000);
await state('AFTER_ENTER');
await shot('enter');

// Manual flight: turn left and climb for a few seconds.
await page.keyboard.down('KeyA');
await page.keyboard.down('KeyW');
await page.waitForTimeout(3500);
await page.keyboard.up('KeyA');
await page.keyboard.up('KeyW');
await state('AFTER_MANUAL');
await shot('manual');

// Resume autopilot, then jump ahead to a long cruise leg (Mwanza, leg 7).
await page.evaluate(() => (document.getElementById('flight-auto')).click());
await page.waitForTimeout(1500);
for (let i = 0; i < 6; i++) {
  await page.evaluate(() => window.__flight.skip());
}
await page.evaluate(() => window.__flight.teleport(34.2, -4.8, 5500, 7));
await page.waitForTimeout(10000);
await state('AFTER_SKIP');
await shot('cruise');

// Exit back to orbit view.
await page.evaluate(() => (document.getElementById('flight-exit')).click());
await page.waitForTimeout(5000);
await state('AFTER_EXIT');
await shot('exit');

console.log('ERRORS', JSON.stringify(errors.slice(0, 6)));
await browser.close();
