const { chromium, devices } = require('playwright') /* 需先 npm run preview */;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ ...devices['Pixel 7 landscape'] });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => { window.__waitSim = (s) => new Promise((r) => { const g = window.__RE; const t0 = g.elapsed; const f = () => (g.elapsed - t0 >= s ? r() : setTimeout(f, 20)); f(); }); });
  await p.goto('http://localhost:4173/');
  await p.waitForFunction(() => window.__RE, null, { timeout: 60000 });
  await p.waitForTimeout(800);
  await p.tap('[data-act=start]'); await p.waitForTimeout(300); await p.tap('.diff-normal');
  await p.waitForTimeout(2000);
  const pos = () => p.evaluate(() => { const q = window.__RE.player.position; return [q.x, q.y, q.z].map((v) => +v.toFixed(2)); });
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const r = {};
  r.state = await p.evaluate(() => window.__RE.state);
  r.touchClass = await p.evaluate(() => document.body.classList.contains('touch'));
  // 搖桿：左下拖曳往上
  const a = await pos();
  await touch('touchStart', 150, 300); await touch('touchMove', 150, 280); await touch('touchMove', 150, 240);
  await p.evaluate(() => window.__waitSim(1.2));
  await touch('touchEnd');
  const b2 = await pos(); r.joystickMoved = +Math.hypot(b2[0] - a[0], b2[2] - a[2]).toFixed(2);
  // 視角：右側拖曳
  r.elAt = await p.evaluate(() => { const e = document.elementFromPoint(540, 255); return e.className || e.tagName; });
  await p.evaluate(() => { window.__lk = 0; const z = document.querySelector('.t-right'); z.addEventListener('pointermove', () => window.__lk++); z.addEventListener('pointerdown', () => window.__lk += 100); });
  const yaw0 = await p.evaluate(() => window.__RE.camRig.yaw);
  await touch('touchStart', 540, 255); await touch('touchMove', 590, 255); await touch('touchMove', 640, 255); await touch('touchEnd');
  await p.evaluate(() => window.__waitSim(0.2));
  r.lk = await p.evaluate(() => window.__lk);
  r.yawChanged = +((await p.evaluate(() => window.__RE.camRig.yaw)) - yaw0).toFixed(3);
  // 跳躍按鈕
  const jb = await p.locator('.t-jump').boundingBox();
  const y0 = (await pos())[1];
  const peak = p.evaluate(() => new Promise((res) => { const g = window.__RE; const t0 = g.elapsed; let m = -1e9; const f = () => { m = Math.max(m, g.player.position.y); g.elapsed - t0 > 0.8 ? res(m) : requestAnimationFrame(f); }; f(); }));
  await touch('touchStart', jb.x + jb.width / 2, jb.y + jb.height / 2); await p.waitForTimeout(80); await touch('touchEnd');
  r.jumpRise = +((await peak) - y0).toFixed(2);
  // 切換到地形模式（工具列）並用主要按鈕
  await p.tap('.tool-slot[data-mode=terrain]');
  r.mode = await p.evaluate(() => window.__RE.manip.mode.id);
  r.ctxButtons = await p.locator('.t-ctx .t-btn').count();
  // 操控面板按鈕
  await p.tap('.hbtn[data-act=dock]');
  r.dockOpen = await p.evaluate(() => !document.querySelector('#dock').classList.contains('hidden'));
  await p.screenshot({ path: '/tmp/shots/touch-dock.png' });
  await p.tap('#dock [data-act=dock]');
  // 暫停
  await p.tap('.hbtn[data-act=pause]');
  r.paused = await p.evaluate(() => window.__RE.state);
  r.errors = errs;
  console.log(JSON.stringify(r));
  await b.close();
})();
