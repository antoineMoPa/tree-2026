// Usage: node scripts/check-touch-zoom.mjs <url> [outDir]. Swipes and pinches on an emulated phone.
import { chromium, devices } from 'playwright';
const [url = 'http://localhost:5199/', outDir] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = false;
try {
  const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
  const page = await (await browser.newContext(phone)).newPage();
  page.on('pageerror', (e) => { failed = true; console.log('[pageerror]', e.message); });
  await page.goto(url);
  await page.waitForFunction(() => window.treeReady === true, null, { timeout: 120000 });
  const cdp = await page.context().newCDPSession(page);
  const sendTouch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  /** Drags each finger from its start to its end point. */
  const dragFingers = async (fingers, steps = 10) => {
    await sendTouch('touchStart', fingers.map(([from]) => from));
    for (let i = 1; i <= steps; i++) {
      await sendTouch('touchMove', fingers.map(([a, b]) => [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]));
    }
    await sendTouch('touchEnd', []);
  };
  /** Waits until the zoom level holds still for 20 frames. */
  const readSettledZoom = () => page.evaluate(() => new Promise((resolve) => {
    let last = NaN, still = 0;
    const tick = () => {
      const level = window.readZoomLevel();
      still = level === last ? still + 1 : 0;
      last = level;
      if (still >= 20) resolve(level); else requestAnimationFrame(tick);
    };
    tick();
  }));
  const shoot = (name) => outDir && page.screenshot({ path: `${outDir}/${name}.png` });
  const check = (label, ok, value) => { if (!ok) failed = true; console.log(ok ? 'ok  ' : 'FAIL', label, value); };

  await shoot('0-rest');
  await dragFingers([[[300, 400], [100, 410]]]);
  let zoom = await readSettledZoom();
  check('horizontal swipe does not zoom', zoom === 0, zoom);
  await shoot('1-sideways');
  await dragFingers([[[200, 650], [200, 250]]]);
  const released = await page.evaluate(() => window.readZoomLevel());
  zoom = await readSettledZoom();
  check('swipe up goes deeper, with momentum', zoom > 0.36, `${released} at release, settles at ${zoom}`);
  await shoot('2-swiped');
  let before = zoom;
  await dragFingers([[[180, 400], [60, 400]], [[220, 400], [340, 400]]]);
  zoom = await readSettledZoom();
  check('pinch out goes deeper', zoom > before + 0.3, zoom);
  before = zoom;
  await dragFingers([[[60, 400], [180, 400]], [[340, 400], [220, 400]]]);
  zoom = await readSettledZoom();
  check('pinch in comes back', zoom < before - 0.3, zoom);
  let swipes = 0;
  while (zoom < 2 && swipes++ < 12) { await dragFingers([[[200, 650], [200, 250]]]); zoom = await readSettledZoom(); }
  check('swipes pass several windows', zoom >= 2, `${zoom} after ${swipes} more swipes`);
  await shoot('3-deep');
  swipes = 0;
  while (zoom > 0 && swipes++ < 20) { await dragFingers([[[200, 250], [200, 650]]]); zoom = await readSettledZoom(); }
  check('swipes down return to rest', zoom === 0, zoom);
  await shoot('4-back');
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
