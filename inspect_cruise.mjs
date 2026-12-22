import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const out = process.argv[3] || '/tmp/cruise.png';
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(9000);
await page.evaluate(() => document.getElementById('plane-toggle').click());
await page.waitForTimeout(1500);
await page.evaluate(() => window.__flight.teleport(34.2, -4.8, 10000, 7));
await page.waitForTimeout(6000);
const info = await page.evaluate(() => ({
  flight: window.__flight.getState(),
  mapZoom: window.__map.getZoom(),
  mapPitch: window.__map.getPitch(),
  layers: window.__map.getStyle().layers.map((l) => l.id).filter((id) => /region|overview|places/.test(id)),
  visibleRegionLabels: window.__map.queryRenderedFeatures({ layers: ['region-labels'] }).length,
  visibleLake: window.__map.queryRenderedFeatures({ layers: ['overview-lakes'] }).length,
}));
console.log(JSON.stringify(info));
await page.screenshot({ path: out, timeout: 150000 });
await browser.close();
