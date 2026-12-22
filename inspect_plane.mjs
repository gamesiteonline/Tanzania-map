import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const out = process.argv[3] || '/tmp/plane';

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
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text().slice(0, 300)}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e).slice(0, 300)}`));
page.on('crash', () => logs.push('PAGE CRASHED'));
page.on('close', () => logs.push('PAGE CLOSED'));
page.on('response', (r) => {
  if (r.url().includes('plane.glb') || r.url().includes('.glb')) {
    logs.push(`RESP ${r.status()} ${r.url()}`);
  }
});

await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(8000);

// Enter plane mode.
await page.evaluate(() => document.getElementById('plane-toggle').click());
await page.waitForTimeout(3000);
logs.push('--- after enter ---');

try {
  const info = await page.evaluate(() => {
    const ov = document.getElementById('plane3d');
    const c = document.querySelector('#plane3d canvas');
    const sp = document.getElementById('plane-sprite');
    return {
      overlayDisplay: ov ? getComputedStyle(ov).display : null,
      overlaySize: ov ? [ov.clientWidth, ov.clientHeight] : null,
      canvas: !!c,
      canvasSize: c ? [c.width, c.height] : null,
      spriteOpacity: sp ? getComputedStyle(sp).opacity : null,
      flight: window.__flight ? window.__flight.getState() : null,
    };
  });
  logs.push(`STATE ${JSON.stringify(info)}`);
} catch (e) {
  logs.push(`evaluate failed: ${String(e).slice(0, 300)}`);
}

await page.waitForTimeout(4000);
try {
  const after = await page.evaluate(() => {
    const sp = document.getElementById('plane-sprite');
    return { spriteOpacity: sp ? getComputedStyle(sp).opacity : null };
  });
  logs.push(`AFTER ${JSON.stringify(after)}`);
} catch (e) {
  logs.push(`after-eval failed: ${String(e).slice(0, 200)}`);
}
try {
  await page.screenshot({ path: `${out}.png`, timeout: 60000 });
  logs.push('screenshot ok');
} catch (e) {
  logs.push(`screenshot failed: ${String(e).slice(0, 300)}`);
}

console.log(logs.join('\n'));
await browser.close();
