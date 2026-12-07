// Usage: node scripts/screenshot.mjs <url> <out.png> [azimuthDeg] [distance]
import { chromium } from 'playwright';
const [url = 'http://localhost:5199/', out = 'shot.png', azimuth, distance] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('console', (m) => console.log('[console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url);
await page.waitForFunction(() => window.treeReady === true, null, { timeout: 120000 });
console.log(await page.textContent('#stats'));
console.log('frame ms', await page.evaluate(() => window.measureFrameMs(30)));

if (azimuth !== undefined) {
  await page.mouse.move(700, 450);
  await page.mouse.down();
  await page.mouse.move(700 + Number(azimuth) * 4, 450, { steps: 10 });
  await page.mouse.up();
  if (distance) for (let i = 0; i < Math.abs(Number(distance)); i++) await page.mouse.wheel(0, Math.sign(Number(distance)) * 100);
  await page.waitForTimeout(1500);
}
await page.screenshot({ path: out });
await browser.close();
