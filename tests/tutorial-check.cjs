// 新手教學與任務卡指引檢查（Pixel 7 橫向觸控模擬）。需先 npm run preview。
const { chromium, devices } = require('playwright');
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
  await p.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const step = () => p.evaluate(() => ({ i: window.__RE.ui.tutorial.i, active: window.__RE.ui.tutorial.active, title: document.querySelector('.coach-title')?.textContent }));
  const r = { steps: [] };
  r.steps.push(await step());
  await p.screenshot({ path: '/tmp/shots/t1-move.png' });
  // 1 移動
  await touch('touchStart', 150, 300); await touch('touchMove', 150, 270); await touch('touchMove', 150, 230);
  await p.evaluate(() => window.__waitSim(1.5)); await touch('touchEnd');
  await p.evaluate(() => window.__waitSim(1));
  r.steps.push(await step());
  // 2 視角
  for (let k = 0; k < 3; k++) { await touch('touchStart', 540, 255); await touch('touchMove', 610, 255); await touch('touchMove', 680, 255); await touch('touchEnd'); }
  await p.evaluate(() => window.__waitSim(1));
  r.steps.push(await step());
  await p.screenshot({ path: '/tmp/shots/t3-jump.png' });
  // 3 跳躍
  const jb = await p.locator('.t-jump').boundingBox();
  await touch('touchStart', jb.x + jb.width / 2, jb.y + jb.height / 2); await p.waitForTimeout(80); await touch('touchEnd');
  await p.evaluate(() => window.__waitSim(1));
  r.steps.push(await step());
  await p.screenshot({ path: '/tmp/shots/t4-goal.png' });
  await p.tap('.coach-next');
  await p.waitForTimeout(300);
  r.steps.push(await step());
  r.wpTarget = await p.evaluate(() => !!window.__RE.ui.tutorial.target());
  await p.screenshot({ path: '/tmp/shots/t5-select.png' });
  // 5 選取：切到物體模式、走近藍色方塊並對準後輕點右側
  await p.tap('.tool-slot[data-mode=object]');
  await p.evaluate(async () => {
    const g = window.__RE; const e = g.objects.entities.find((x) => x.name === '藍色方塊');
    const bp = e.body.position; g.player.body.position.set(bp.x, bp.y + 1.5, bp.z + 4); g.player.body.velocity.set(0, 0, 0);
    g.camRig.yaw = 0; g.camRig.pitch = 0.1; await window.__waitSim(1);
    // 調整視角直到準星對準方塊
    for (let k = 0; k < 60; k++) { const h = g.manip.aim(); window.__aim = h?.entity?.name || (h?.terrain ? '地形' : '-'); if (h?.entity === e) break; g.camRig.pitch -= 0.015; await new Promise((r) => setTimeout(r, 60)); }
  });
  r.aim = await p.evaluate(() => window.__aim);
  await touch('touchStart', 640, 300); await p.waitForTimeout(60); await touch('touchEnd');
  await p.evaluate(() => window.__waitSim(1.2));
  r.selected = await p.evaluate(() => window.__RE.manip.selection.length);
  r.steps.push(await step());
  await p.screenshot({ path: '/tmp/shots/t6-grab.png' });
  // 6 抓取再放下
  const gb = p.locator('.t-ctx [data-key=KeyE]');
  await gb.tap(); await p.evaluate(() => window.__waitSim(0.8));
  r.held = await p.evaluate(() => window.__RE.manip.held.length);
  await gb.tap(); await p.evaluate(() => window.__waitSim(1.2));
  r.steps.push(await step());
  await p.screenshot({ path: '/tmp/shots/t7-abilities.png' });
  await p.tap('.coach-next');
  await p.waitForTimeout(400);
  r.after = await step();
  r.done = await p.evaluate(() => window.__RE.settings.progress.tutorialDone);
  // 任務卡：靠近重力懸崖
  await p.evaluate(async () => { const g = window.__RE; g.player.body.position.set(0, g.terrain.heightAt(0, -55) + 2, -55); g.player.body.velocity.set(0, 0, 0); await window.__waitSim(1); });
  await p.waitForTimeout(500);
  r.card = await p.evaluate(() => ({ open: document.querySelector('.quest-card').classList.contains('open'), ability: document.querySelector('.qa-text')?.textContent, steps: document.querySelectorAll('.qc-steps li').length, goal: document.querySelector('.qc-goal').textContent }));
  await p.screenshot({ path: '/tmp/shots/t8-guide.png' });
  await p.tap('.qa-switch');
  await p.waitForTimeout(300);
  r.modeAfterSwitch = await p.evaluate(() => window.__RE.manip.mode.id);
  r.okShown = await p.evaluate(() => getComputedStyle(document.querySelector('.qa-ok')).display !== 'none');
  await p.screenshot({ path: '/tmp/shots/t9-switched.png' });
  r.quality = await p.evaluate(() => ({ level: window.__RE.qualityLevel, auto: window.__RE.autoActive, pr: window.__RE.renderer.getPixelRatio() }));
  r.errors = errs;
  console.log(JSON.stringify(r, null, 1));
  await b.close();
})();
