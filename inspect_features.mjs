import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const outPrefix = process.argv[3] || '/tmp/feat';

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
  const path = `${outPrefix}-${name}.png`;
  const ui = await page.evaluate(() => ({
    body: document.body.className,
    sub: document.getElementById('region-subtitle')?.textContent,
    hud: getComputedStyle(document.querySelector('.hud-flight')).display,
    zoom: window.__map ? Number(window.__map.getZoom().toFixed(2)) : null,
    lng: window.__map ? window.__map.getCenter().lng.toFixed(3) : null,
    lat: window.__map ? window.__map.getCenter().lat.toFixed(3) : null,
  }));
  console.log(`PRE-SHOT ${name} ${JSON.stringify(ui)}`);
  await page.screenshot({ path, timeout: 150000 });
  const { statSync } = await import('node:fs');
  console.log(`SHOT ${path} ${statSync(path).size} bytes mtime=${statSync(path).mtime.toISOString()}`);
};
const state = async (label, extra) => {
  const info = await page.evaluate((q) => {
    const m = window.__map;
    const out = {
      zoom: m ? Number(m.getZoom().toFixed(2)) : null,
      pitch: m ? Number(m.getPitch().toFixed(1)) : null,
      bearing: m ? Number(m.getBearing().toFixed(1)) : null,
      loaded: m ? m.loaded() : null,
      styleLoaded: m ? m.isStyleLoaded() : null,
    };
    try {
      const f = window.__flight;
      if (f) Object.assign(out, { flight: f.getState() });
      if (q.tall) out.tallBuildings = m
        .queryRenderedFeatures({ layers: ['buildings-3d'] })
        .filter((x) => (x.properties.lm ?? 0) == 1)
        .slice(0, 6)
        .map((x) => ({ name: x.properties.name, h: x.properties.height }));
      if (q.airport) {
        out.airportAreas = m.queryRenderedFeatures({ layers: ['airport-area'] }).length;
        out.airportLines = m.queryRenderedFeatures({ layers: ['airport-line'] }).length;
      }
      if (q.landmarks) out.landmarkLabels = m.queryRenderedFeatures({ layers: ['landmark-labels'] })
        .slice(0, 6).map((x) => x.properties.name);
      if (q.plane) out.plane3d = m.queryRenderedFeatures({ layers: ['plane-3d'] }).length;
    } catch (e) {
      out.queryError = String(e).slice(0, 160);
    }
    return out;
  }, extra || {});
  console.log(label, JSON.stringify(info));
};

// City centre — twin towers + glass landmarks.
await page.evaluate(() => window.__map.jumpTo({ center: [39.2835, -6.8165], zoom: 15.3, pitch: 64, bearing: -32 }));
await page.waitForTimeout(8000);
await state('CITY', { tall: true, landmarks: true });
await shot('city');

// PSPF twin towers close-up.
await page.evaluate(() => window.__map.jumpTo({ center: [39.2872, -6.8175], zoom: 16.6, pitch: 66, bearing: 10 }));
await page.waitForTimeout(6000);
await state('TWIN', { tall: true, landmarks: true });
await shot('twin');

// Airport — runway + apron.
await page.evaluate(() => window.__map.jumpTo({ center: [39.204, -6.872], zoom: 14.3, pitch: 58, bearing: 30 }));
await page
  .waitForFunction(() => window.__map && window.__map.areTilesLoaded(), null, { timeout: 60000 })
  .catch(() => console.log('tiles wait timed out'));
await page.waitForTimeout(6000);
await state('AIRPORT', { airport: true });
await shot('airport');

// Plane mode — GLB tourist plane rendered by the three.js overlay.
await page.evaluate(() => document.getElementById('plane-toggle').click());
await page.waitForTimeout(7000);
const planeInfo = await page.evaluate(() => {
  const c = document.querySelector('#plane3d canvas');
  const sp = document.getElementById('plane-sprite');
  const ov = document.getElementById('plane3d');
  return {
    overlayDisplay: ov ? getComputedStyle(ov).display : null,
    overlaySize: ov ? [ov.clientWidth, ov.clientHeight] : null,
    canvas: !!c,
    canvasSize: c ? [c.width, c.height] : null,
    spriteOpacity: sp ? getComputedStyle(sp).opacity : null,
  };
});
console.log('PLANE3D', JSON.stringify(planeInfo));
await state('PLANE', {});
await shot('plane3d');

console.log('ERRORS', JSON.stringify(errors.slice(0, 6)));
await browser.close();
