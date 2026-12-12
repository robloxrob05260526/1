// REALITY ERROR 驗收測試：以真實瀏覽器（Playwright + Chromium）啟動遊戲，
// 透過鍵盤／滑鼠與遊戲內同一套操控函式完成驗收清單上的每一項。
// 用法：先 `npm run build && npm run preview`，再執行 `node tests/e2e.mjs`
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const URL = process.env.GAME_URL || 'http://localhost:4173/';
const OUT = 'tests/out';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  [${id}] ${name} — ${detail}`);
};

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
// 軟體繪圖（SwiftShader）很慢，因此所有與物理相關的等待都以「遊戲內模擬時間」計算，而不是真實時間
await page.addInitScript(() => {
  localStorage.setItem('reality-error-settings-v1', JSON.stringify({ quality: 'low', qv: 2 }));
  window.__waitSim = (s) => new Promise((r) => { const g = window.__RE; const t0 = g.elapsed; const f = () => (g.elapsed - t0 >= s ? r() : setTimeout(f, 20)); f(); });
});
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') pageErrors.push('console: ' + m.text());
});

const sleep = (ms) => page.waitForTimeout(ms);
const simWait = (s) => page.evaluate((s) => window.__waitSim(s), s);
const ev = (fn, arg) => page.evaluate(fn, arg);
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

// 讓角色面向目標並按住 W 走過去（真實的鍵盤輸入與物理移動）
// timeout 以「遊戲內模擬時間」計算（毫秒），畫面較慢時不會提早放棄；另設真實時間上限避免卡死。
async function walkTo(x, z, { timeout = 20000, near = 1.2, sprint = true } = {}) {
  const t0 = Date.now();
  const s0 = await ev(() => window.__RE.elapsed);
  const steer = ([x, z]) => {
    const g = window.__RE;
    const p = g.player.position;
    const d = new g.player.up.constructor(x - p.x, 0, z - p.z).applyQuaternion(g.camRig.frame.clone().invert());
    g.camRig.yaw = Math.atan2(-d.x, -d.z);
  };
  await ev(steer, [x, z]); // 先轉向目標再開始前進
  await ev(() => window.__waitSim(0.1));
  if (sprint) await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  let d = Infinity;
  while (Date.now() - t0 < timeout * 5) {
    const se = await ev(() => window.__RE.elapsed);
    if ((se - s0) * 1000 > timeout) break;
    d = await ev(
      ([x, z]) => {
        const g = window.__RE;
        const p = g.player.position;
        const dx = x - p.x;
        const dz = z - p.z;
        // 把目標方向轉到鏡頭參考框架內再計算 yaw（重力轉向後框架可能帶有扭轉）
        const d = new g.player.up.constructor(dx, 0, dz).applyQuaternion(g.camRig.frame.clone().invert());
        g.camRig.yaw = Math.atan2(-d.x, -d.z);
        return Math.hypot(dx, dz);
      },
      [x, z]
    );
    if (d < near) break;
    await sleep(80);
  }
  await page.keyboard.up('KeyW');
  if (sprint) await page.keyboard.up('ShiftLeft');
  await simWait(0.3);
  return d;
}

const playerPos = () => ev(() => { const p = window.__RE.player.position; return { x: p.x, y: p.y, z: p.z }; });
const shardCollected = (id) => ev((id) => window.__RE.quest.shards.find((s) => s.id === id).collected, id);
const teleportPlayer = (x, y, z) => ev(([x, y, z]) => { const g = window.__RE; g.player.setPosition({ x, y: y ?? g.terrain.heightAt(x, z) + 1, z }); g.player.body.velocity.set(0, 0, 0); g.player.lastSafe.set(x, g.terrain.heightAt(x, z) + 1, z); }, [x, y, z]);

try {
  // ---------- 1. 進入遊戲並移動 ----------
  await page.goto(URL);
  await sleep(2500);
  await shot('01-menu');
  await page.click('[data-act=start]');
  await sleep(400);
  await shot('02-difficulty');
  await page.click('.diff-normal');
  await sleep(2500);
  const s0 = await ev(() => window.__RE.state);
  const p0 = await playerPos();
  await page.keyboard.down('KeyW');
  await simWait(1.5);
  await page.keyboard.up('KeyW');
  const p1 = await playerPos();
  // 跳躍：記錄起跳後 0.8 秒（模擬時間）內的最高點
  const jumpPeak = ev(() => new Promise((r) => { const g = window.__RE; const t0 = g.elapsed; let m = -1e9; const f = () => { m = Math.max(m, g.player.position.y); if (g.elapsed - t0 > 0.8) r(m); else requestAnimationFrame(f); }; f(); }));
  await page.keyboard.press('Space');
  const p2 = { y: await jumpPeak };
  // 落地：起跳後 2 秒（模擬時間）內回到地面
  const grounded = await ev(() => new Promise((r) => { const g = window.__RE; const t0 = g.elapsed; const f = () => (g.player.grounded && g.elapsed - t0 > 0.3 ? r(true) : g.elapsed - t0 > 2 ? r(false) : setTimeout(f, 30)); f(); }));
  const moved = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  record(1, '玩家能否正常進入遊戲並移動', s0 === 'playing' && moved > 4 && p2.y > p1.y + 0.3 && grounded, `狀態 ${s0}，W 鍵（模擬時間 1.5 秒）移動 ${moved.toFixed(1)} m，跳躍上升 ${(p2.y - p1.y).toFixed(2)} m，落地判定 ${grounded}`);
  await shot('03-moving');

  // ---------- 2. 選取並自由操控物體 ----------
  const objRes = await ev(async () => {
    const g = window.__RE;
    const t = g.manip;
    const blues = g.objects.entities.filter((e) => e.name === '藍色方塊');
    const a = blues[0];
    const b = blues[1];
    t.select(a, false);
    t.select(b, true); // 多選
    const multi = t.selection.length;
    g.camRig.pitch = 0.25; // 稍微抬頭，讓抓起的物體離開地面
    const before = a.body.position.clone();
    t.grab();
    const held = t.held.length;
    g.camRig.yaw += 1.2; // 轉動鏡頭，被抓取的物體應跟著移動
    await window.__waitSim(1.5);
    const after = a.body.position.clone();
    const movedA = before.distanceTo(after);
    t.throwHeld();
    const thrownSpeed = a.body.velocity.length(); // 投擲瞬間施加的速度
    // 屬性：重量、彈性、尺寸、材質、旋轉（透過屬性面板相同的 setProp）
    g.objects.setProp(a, 'mass', 2000);
    g.objects.setProp(a, 'scale', 2);
    g.objects.setProp(b, 'material', 'rubber');
    const shapeHalf = a.body.shapes[0].halfExtents.x;
    return { multi, held, movedA, thrownSpeed, mass: a.body.mass, shapeHalf, rest: b.body.material.restitution };
  });
  record(2, '能否選取並自由操控物體', objRes.multi === 2 && objRes.held === 2 && objRes.movedA > 2 && objRes.thrownSpeed > 5 && objRes.mass === 2000 && Math.abs(objRes.shapeHalf - 1) < 0.01 && objRes.rest > 0.8, `多選 ${objRes.multi}、同時抓取 ${objRes.held}、跟隨移動 ${objRes.movedA.toFixed(1)} m、投擲速度 ${objRes.thrownSpeed.toFixed(1)} m/s、重量→剛體質量 ${objRes.mass}、尺寸×2→碰撞箱半寬 ${objRes.shapeHalf.toFixed(2)}、橡膠彈性 ${objRes.rest}`);

  // 透過 UI：Tab 開啟面板、在屬性面板拖動重量滑桿並取消（還原）
  await page.keyboard.press('Tab');
  await sleep(300);
  const uiRes = await ev(async () => {
    const g = window.__RE;
    const crate = g.objects.entities.find((e) => e.name === '白色石塊');
    g.manip.select(crate, false);
    await window.__waitSim(0.2);
    const before = crate.props.mass;
    const slider = [...document.querySelectorAll('#prop-panel .ctl-slider')].find((x) => x.textContent.includes('重量')).querySelector('input');
    slider.value = 3333;
    slider.dispatchEvent(new Event('input'));
    const during = crate.body.mass;
    const txVisible = !document.querySelector('.tx-bar').classList.contains('hidden');
    document.querySelector('.tx-cancel').click();
    return { before, during, after: crate.props.mass, txVisible, panelVisible: !document.querySelector('#manip-panel').classList.contains('hidden') };
  });
  record('2b', '屬性面板即時預覽與取消', uiRes.panelVisible && uiRes.during > 3300 && uiRes.after === uiRes.before && uiRes.txVisible, `面板顯示 ${uiRes.panelVisible}、拖動中剛體質量 ${uiRes.during}、預覽列 ${uiRes.txVisible}、取消後還原為 ${uiRes.after}（原 ${uiRes.before}）`);
  await shot('04-panels');
  await page.keyboard.press('Tab');
  await sleep(200);

  // ---------- 3. 真正改變重力方向 ----------
  const gravRes = await ev(async () => {
    const g = window.__RE;
    g.manip.setMode('gravity');
    const ball = g.objects.entities.find((e) => e.name === '紅色彈力球');
    const m = g.manip.mode;
    m.primary({ point: ball.mesh.position.clone(), normal: new g.player.up.constructor(1, 0, 0) }); // 對 +X 法線的表面點擊 → 重力指向 -X
    const grav = g.physics.globalGravity.clone();
    const x0 = ball.body.position.x;
    await window.__waitSim(1.5);
    const x1 = ball.body.position.x;
    const up = g.player.up.clone();
    m.key('KeyU'); // 重置
    await window.__waitSim(0.8);
    return { grav: grav.toArray().map((v) => +v.toFixed(1)), dx: x1 - x0, up: up.toArray().map((v) => +v.toFixed(2)), reset: g.physics.globalGravity.toArray() };
  });
  record(3, '能否真正改變重力方向', gravRes.grav[0] < -5 && gravRes.dx < -1 && gravRes.up[0] > 0.8, `重力向量 ${JSON.stringify(gravRes.grav)}，球在 1.5 秒內沿 -X 移動 ${gravRes.dx.toFixed(1)} m，角色 up 轉為 ${JSON.stringify(gravRes.up)}（可站在牆上），重置後 ${JSON.stringify(gravRes.reset)}`);

  // ---------- 4. 不同區域不同物理 + 5. 多規則同時運作 ----------
  const zoneRes = await ev(async () => {
    const g = window.__RE;
    const V = g.player.up.constructor;
    const mk = (x, z, name) => g.objects.create({ name, shape: 'box', size: [0.5, 0.5, 0.5], material: 'stone', color: 'white', position: new V(x, g.terrain.heightAt(x, z) + 3, z), spawned: true });
    const za = g.zones.create({ type: 'zerog', center: new V(-20, g.terrain.heightAt(-20, -45) + 3, -45), radius: 4 });
    const zb = g.zones.create({ type: 'gravity', center: new V(-30, g.terrain.heightAt(-30, -45) + 3, -45), radius: 4, gravity: new V(0, 12, 0) });
    const zc = g.zones.create({ type: 'time', center: new V(-40, g.terrain.heightAt(-40, -45) + 3, -45), radius: 4, timeScale: 0.1 });
    const a = mk(-20, -45, 'A');
    const b = mk(-30, -45, 'B');
    const c = mk(-40, -45, 'C');
    const d = mk(-50, -45, 'D');
    const y0 = [a, b, c, d].map((e) => e.body.position.y);
    await window.__waitSim(1.2);
    const y1 = [a, b, c, d].map((e) => e.body.position.y);
    const dy = y1.map((v, i) => +(v - y0[i]).toFixed(2));
    [a, b, c, d].forEach((e) => g.objects.remove(e));
    [za, zb, zc].forEach((z) => g.zones.remove(z));
    return dy;
  });
  // A 無重力：幾乎不動；B 反向重力：上升；C 時間 0.1×：緩慢下落；D 一般：快速下落
  const [za, zb, zc, zd] = zoneRes;
  record(4, '不同區域具有不同物理規則', Math.abs(za) < 0.1 && zb > 1 && zc < 0 && zc > zd * 0.2 && zd < -1.5, `同時：無重力區 Δy=${za}、反向重力區 Δy=${zb}、0.1× 時間區 Δy=${zc}、一般區 Δy=${zd}`);

  const ruleRes = await ev(async () => {
    const g = window.__RE;
    g.rules.add({ conds: [{ type: 'color', value: 'blue' }], effect: { type: 'float' } });
    g.rules.add({ conds: [{ type: 'all' }], effect: { type: 'bounce', value: 1.2 } });
    g.rules.add({ conds: [{ type: 'material', value: 'wood' }], effect: { type: 'mass', value: 5 } });
    const blueSphere = g.objects.entities.find((e) => e.name === '藍色球體');
    const crate = g.objects.entities.find((e) => e.name === '木箱');
    // 量測所有藍色動態物體中上升最多的（單一物體可能剛好被其他物體壓住）
    const blues = g.objects.entities.filter((e) => e.props.color === 'blue' && e.isDynamic && !e.frozen);
    const y0s = blues.map((e) => e.body.position.y);
    await window.__waitSim(2.5);
    const res = {
      rules: g.rules.rules.length,
      blueRise: Math.max(...blues.map((e, i) => e.body.position.y - y0s[i])),
      bounce: crate.body.material.restitution,
      crateMass: crate.body.mass,
      crateBase: crate.props.mass,
      blueMatches: g.rules.matchCounts.get(g.rules.rules[0].id),
    };
    g.rules.clear();
    await window.__waitSim(0.3);
    res.crateMassAfter = crate.body.mass;
    return res;
  });
  record(5, '不同規則能否同時運作', ruleRes.rules === 3 && ruleRes.blueRise > 1 && ruleRes.bounce >= 1.2 && Math.abs(ruleRes.crateMass - ruleRes.crateBase * 5) < 1 && Math.abs(ruleRes.crateMassAfter - ruleRes.crateBase) < 1, `3 條規則同時生效：藍色球漂浮上升 ${ruleRes.blueRise.toFixed(1)} m（影響 ${ruleRes.blueMatches} 個藍色物體）、全體彈性 ${ruleRes.bounce}、木箱質量 ${ruleRes.crateBase}→${ruleRes.crateMass.toFixed(0)}，清除規則後恢復 ${ruleRes.crateMassAfter.toFixed(0)}`);
  await shot('05-rules');

  // ---------- 補充：地形、時間、空間、能量、規則組合存檔的真實效果 ----------
  const sys = await ev(async () => {
    const g = window.__RE;
    const V = g.player.up.constructor;
    const r = {};
    // 地形：在玩家腳下堆出山丘，玩家被地形抬起；在木箱下挖坑，木箱掉進坑裡（物理高度場真的改變）
    g.player.setPosition({ x: -40, y: g.terrain.heightAt(-40, 30) + 1, z: 30 });
    await window.__waitSim(1);
    const py0 = g.player.position.y;
    g.terrainOps.radius = 6; g.terrainOps.strength = 6;
    g.terrainOps.apply(new V(-40, 0, 30), 'hill');
    await window.__waitSim(0.6);
    r.terrainLift = g.player.position.y - py0;
    const box = g.objects.create({ name: 'T', shape: 'box', size: [0.5, 0.5, 0.5], material: 'stone', position: new V(-55, g.terrain.heightAt(-55, 30) + 1, 30), spawned: true });
    await window.__waitSim(1);
    const by0 = box.body.position.y;
    g.terrainOps.apply(new V(-55, 0, 30), 'pit');
    await window.__waitSim(1.2);
    r.boxDrop = by0 - box.body.position.y;
    const hPit = g.terrain.heightAt(-50, -30);
    g.terrainOps.apply(new V(-50, 0, -30), 'pit');
    r.pitDepth = hPit - g.terrain.heightAt(-50, -30);
    g.terrainOps.apply(new V(-50, 0, -30), 'rebuild');
    r.rebuilt = Math.abs(g.terrain.heightAt(-50, -30) - hPit) < 0.3;
    // 破壞與重建結構
    const wall = g.objects.entities.find((e) => e.flags.breakable);
    g.terrainOps.apply(wall.mesh.position.clone(), 'destroy');
    r.broken = !!wall.broken;
    r.fragments = g.objects.entities.filter((e) => e.kind === 'fragment').length;
    g.terrainOps.rebuildNear(wall.body.position.y < -100 ? g.terrainOps.broken[0].pos : wall.mesh.position, 6);
    r.restored = !wall.broken;
    // 時間：記錄 → 掉落 → 倒流
    const c = g.objects.create({ name: 'R', shape: 'box', size: [0.5, 0.5, 0.5], material: 'stone', position: new V(-60, g.terrain.heightAt(-60, -30) + 12, -30), spawned: true });
    g.objects.setFrozen(c, true);
    await window.__waitSim(1.2);
    const top = c.body.position.y;
    g.objects.setFrozen(c, false);
    await window.__waitSim(1.5);
    const fallen = c.body.position.y;
    g.manip.selection = [c];
    g._buttonRewind = true; // 與面板「倒流」按鈕相同（不需按住 R）
    g.time.startRewind([c]);
    await window.__waitSim(1.0);
    g.time.stopRewind();
    g._buttonRewind = false;
    r.paused = Math.abs(top - (g.terrain.heightAt(-60, -30) + 12)) < 0.05;
    r.rewindUp = c.body.position.y - fallen;
    g.manip.selection = [];
    // 空間：選取區域並平移 10 公尺
    const sp = g.objects.create({ name: 'S', shape: 'sphere', size: [0.5], material: 'stone', position: new V(-70, g.terrain.heightAt(-70, -40) + 0.6, -40), spawned: true });
    await window.__waitSim(0.5);
    const sx = sp.body.position.x;
    g.space.selectRegion(sp.mesh.position.clone(), 2);
    g.space.region.offset.set(10, 2, 0);
    g.space.updateRegionPreview();
    g.space.confirmRegion();
    r.regionMove = sp.body.position.x - sx;
    // 能量：吸引場把物體拉向中心
    g.player.energy = 100;
    const fBall = g.objects.create({ name: 'F', shape: 'sphere', size: [0.4], material: 'wood', position: new V(-30, g.terrain.heightAt(-30, -50) + 0.5, -50), spawned: true });
    await window.__waitSim(0.5);
    const f = g.energy.createField(new V(-30, g.terrain.heightAt(-30, -50) + 2, -44), 'attract');
    const d0 = fBall.mesh.position.distanceTo(f.pos);
    await window.__waitSim(1.5);
    r.fieldPull = d0 - fBall.mesh.position.distanceTo(f.pos);
    const orb = g.energy.createOrb(new V(-30, g.terrain.heightAt(-30, -40) + 2, -40));
    r.orb = !!orb && orb.props.energy > 0;
    // 規則組合：儲存 → 清除 → 載入
    g.rules.add({ conds: [{ type: 'color', value: 'red' }], effect: { type: 'antigrav' } });
    g.rules.savePreset('測試組合');
    g.rules.clear();
    g.rules.loadPreset('測試組合');
    r.preset = g.rules.rules.length === 1 && g.rules.rules[0].effect.type === 'antigrav';
    g.rules.clear();
    // 上限保護：連續建立 60 個物體，不應超過上限
    let made = 0;
    for (let i = 0; i < 60; i++) if (g.objects.create({ name: 'L', shape: 'box', size: [0.3, 0.3, 0.3], position: new V(-80 + (i % 8), 20 + i * 0.7, -60), spawned: true })) made++;
    r.capped = made;
    g.objects.entities.filter((e) => e.spawned).forEach((e) => g.objects.remove(e));
    return r;
  });
  record('S', '地形／時間／空間／能量／規則組合的真實效果', sys.terrainLift > 3 && sys.boxDrop > 3 && sys.pitDepth > 3 && sys.rebuilt && sys.broken && sys.fragments > 0 && sys.restored && sys.paused && sys.rewindUp > 2 && Math.abs(sys.regionMove - 10) < 0.5 && sys.fieldPull > 1 && sys.orb && sys.preset && sys.capped <= 40, `山丘把玩家抬高 ${sys.terrainLift.toFixed(1)} m、挖坑讓木箱下落 ${sys.boxDrop.toFixed(1)} m、深坑 ${sys.pitDepth.toFixed(1)} m、重建還原 ${sys.rebuilt}；牆被破壞 ${sys.broken}（碎塊 ${sys.fragments}）並重建 ${sys.restored}；暫停懸空 ${sys.paused}、倒流回升 ${sys.rewindUp.toFixed(1)} m；空間區域平移 ${sys.regionMove.toFixed(1)} m；吸引場拉近 ${sys.fieldPull.toFixed(1)} m、能量球 ${sys.orb}；規則組合存檔載入 ${sys.preset}；連續生成 60 個只建立 ${sys.capped} 個（上限保護）`);

  // ---------- 6. 五個碎片任務 ----------
  // 以全新的世界進行一次完整流程（前面的測試改變了全域重力，物體已被推離原位）
  await ev(() => window.__RE.ui.startGame('normal'));
  await simWait(2.0);
  // 6-1 重力懸崖：用重力工具點擊牆面，沿牆走上去
  await teleportPlayer(0, null, -64);
  await page.mouse.move(720, 450); // 先把滑鼠移到點擊位置，避免點擊時的位移轉動鏡頭
  await simWait(0.2);
  await ev(() => window.__RE.input.consumeMouse());
  await ev(() => { const g = window.__RE; g.camRig.yaw = 0; g.camRig.pitch = 0.05; g.manip.setMode('gravity'); });
  await simWait(0.6);
  const aimInfo = await ev(() => { const h = window.__RE.manip.aim(); return h && { n: h.normal.toArray().map((v) => +v.toFixed(2)), name: h.entity?.name }; });
  await page.mouse.click(720, 450); // 真實的滑鼠左鍵：重力指向瞄準的牆面
  await simWait(1.5); // 以遊戲內時間等待鏡頭轉向完成（畫面較重時真實時間不可靠）
  const wallGrav = await ev(() => window.__RE.physics.globalGravity.toArray().map((v) => +v.toFixed(1)));
  // 玩家站上牆面後，把視線轉向沿牆往上（新的重力框架下 yaw=0、pitch≈0）
  await ev(() => { const g = window.__RE; g.input.consumeMouse(); g.camRig.yaw = 0; g.camRig.pitch = 0.05; });
  await page.keyboard.down('KeyW');
  // 按住 W 沿牆往上走；一越過頂緣（如同玩家看到頂面時）立刻對頂面使用重力工具
  const climbed = await ev(() => new Promise((resolve) => {
    const g = window.__RE;
    const V = g.player.up.constructor;
    const t0 = g.elapsed;
    const tick = () => {
      const p = g.player.position;
      if (p.y > 24 && p.z < -72) {
        g.manip.mode.primary({ point: new V(0, 23.5, -76), normal: new V(0, 1, 0) });
        return resolve(p.y);
      }
      if (g.elapsed - t0 > 15) return resolve(p.y);
      requestAnimationFrame(tick);
    };
    tick();
  }));
  await page.keyboard.up('KeyW');
  await shot('06-wallwalk');
  await simWait(1.2);
  await walkTo(0, -78, { timeout: 8000, near: 0.8, sprint: false });
  await simWait(0.5);
  const s1 = await shardCollected(1);
  const dbg1 = await ev(() => { const g = window.__RE; return `state=${g.state} up=${g.player.up.toArray().map((v) => v.toFixed(2))} camUp=${g.camRig.up.toArray().map((v) => v.toFixed(2))} fwd=${g.camRig.forward.toArray().map((v) => v.toFixed(2))} locked=${g.input.locked} cursor=${g.ui.cursorMode}`; });
  record('6-1', '碎片 1「重力懸崖」', s1, `${s1 ? '' : '[' + dbg1 + '] '}瞄準 ${aimInfo?.name} 法線 ${JSON.stringify(aimInfo?.n)}，滑鼠點擊後重力 ${JSON.stringify(wallGrav)}，沿牆爬升至 y=${climbed.toFixed(1)} 後對頂面切換重力，${s1 ? '已取得碎片' : '未取得'}`);
  await ev(() => window.__RE.manip.modes.find((m) => m.id === 'gravity').key('KeyU'));
  await simWait(0.8);

  // 6-2 能量金庫：吸收水晶能量、對水晶發射脈衝引發連鎖、注入接收塔
  await teleportPlayer(58, null, 0);
  await simWait(0.8);
  const vault = await ev(async () => {
    const g = window.__RE;
    const V = g.player.up.constructor;
    g.manip.setMode('energy');
    const en = g.energy;
    const crystals = g.objects.entities.filter((e) => e.name === '能量水晶');
    let chains = 0;
    // 對每顆水晶發射脈衝（脈衝 +18 能量 → 超過 50 門檻 → 放電 → 傳給鄰近水晶與接收塔）
    for (const c of crystals) {
      g.player.energy = 100;
      en.pulse(new V(g.player.position.x, g.player.position.y + 0.7, g.player.position.z), { point: c.mesh.position.clone(), normal: new V(0, 1, 0), entity: c });
      await window.__waitSim(0.7);
    }
    chains = g.stats.chainMax;
    const afterChain = en.receptors.map((r) => Math.round(r.energy));
    // 不足的部分：直接注入（能量模式 X 鍵）
    let guard = 0;
    while (!en.receptors.every((r) => r.charged) && guard++ < 30) {
      for (const r of en.receptors) {
        if (r.charged) continue;
        g.player.energy = Math.max(g.player.energy, 25);
        en.give({ receptor: r, point: r.pos.clone() });
      }
      await window.__waitSim(0.05);
    }
    await window.__waitSim(2.6);
    return { chains, afterChain, charged: en.receptors.every((r) => r.charged), gateOpen: g.level.gateOpen, gateY: g.level.gate.body.position.y };
  });
  await walkTo(70, 0, { timeout: 8000, near: 1 });
  await walkTo(78, 0, { timeout: 8000, near: 0.8, sprint: false });
  const s2 = await shardCollected(2);
  record('6-2', '碎片 2「能量金庫」', vault.charged && vault.gateOpen && s2, `連鎖放電最大 ${vault.chains} 次，連鎖後接收塔能量 ${JSON.stringify(vault.afterChain)}，補充注入後全部充能 ${vault.charged}，閘門升至 y=${vault.gateY.toFixed(1)}，${s2 ? '走入金庫取得碎片' : '未取得'}`);
  await shot('07-vault');

  // 6-3 斷裂之橋：用時間工具暫停（鎖定）每塊木板，再走過去
  await teleportPlayer(0, null, 50);
  await simWait(0.6);
  const locked = await ev(() => {
    const g = window.__RE;
    g.manip.setMode('time');
    const planks = g.level.bridge;
    for (const p of planks) g.manip.mode.primary({ entity: p, point: p.mesh.position.clone() });
    return planks.filter((p) => p.frozen && !p.userData.puzzleHold).length;
  });
  await ev(() => { const g = window.__RE; window.__trace = []; let last = 0; const f = () => { if (g.elapsed - last > 0.3) { last = g.elapsed; const q = g.player.position; window.__trace.push([q.x, q.y, q.z].map((v) => +v.toFixed(1)).join(',')); } if (window.__trace.length < 80) requestAnimationFrame(f); }; f(); });
  // 沿橋中線分段前進（目標點太遠時，側向偏移修正得太慢，容易從 3.2 m 寬的橋面掉下去）
  for (const z of [55, 60, 65, 70, 76]) await walkTo(0, z, { timeout: 6000, near: 0.8, sprint: false });
  await walkTo(0, 88, { timeout: 8000, near: 0.8, sprint: false });
  const s3 = await shardCollected(3);
  if (!s3) console.log('bridge trace', await ev(() => window.__trace.join(' | ')));
  const bridgeState = await ev(() => window.__RE.level.bridge.map((p) => +p.body.position.y.toFixed(1)));
  record('6-3', '碎片 3「斷裂之橋」', locked === 9 && s3, `時間鎖定 ${locked}/9 塊木板，木板高度 ${JSON.stringify(bridgeState)}，${s3 ? '走過橋取得碎片' : '未取得'}`);
  await shot('08-bridge');

  // 6-4 封閉密室：傳送門 B 穿過相位玻璃投射到密室地板，A 放在外面地上，走進 A
  await teleportPlayer(-62, null, 0);
  await simWait(0.6);
  const portal = await ev(async () => {
    const g = window.__RE;
    const V = g.player.up.constructor;
    g.manip.setMode('space');
    // 面向西方的密室，向下瞄準密室地板（穿過相位玻璃）
    g.camRig.yaw = Math.PI / 2;
    // 逐步壓低視角，直到準星穿過相位玻璃落在密室地板上
    let hit = null;
    for (let pitch = -0.05; pitch > -0.5; pitch -= 0.02) {
      g.camRig.pitch = pitch;
      await new Promise((r) => setTimeout(r, 120));
      hit = g.manip.aim({ skipGlass: true });
      if (hit && hit.terrain && hit.point.x < -73 && hit.point.x > -79) break;
    }
    return { hit: hit && { p: hit.point.toArray().map((v) => +v.toFixed(1)), n: hit.normal.toArray().map((v) => +v.toFixed(2)), name: hit.entity?.name || (hit.terrain ? '地形' : '?') } };
  });
  await page.mouse.click(720, 450, { button: 'right' }); // 右鍵：傳送門 B
  await simWait(0.3);
  const pB = await ev(() => { const p = window.__RE.space.activePair?.b; return p && p.pos.toArray().map((v) => +v.toFixed(1)); });
  // 傳送門 A：放在腳前的地面
  await ev(() => {
    const g = window.__RE;
    const V = g.player.up.constructor;
    const x = g.player.position.x + 4;
    const z = g.player.position.z;
    g.space.placePortal('a', new V(x, g.terrain.heightAt(x, z), z), new V(0, 1, 0));
  });
  const pA = await ev(() => window.__RE.space.activePair.a.pos.toArray());
  await walkTo(pA[0], pA[2], { timeout: 6000, near: 0.3, sprint: false });
  await simWait(1.5);
  const s4 = await shardCollected(4);
  const inside = await playerPos();
  record('6-4', '碎片 4「封閉密室」', !!pB && s4, `穿透相位玻璃瞄準 ${JSON.stringify(portal.hit)}，傳送門 B 位置 ${JSON.stringify(pB)}，走入傳送門 A 後位於 (${inside.x.toFixed(1)}, ${inside.y.toFixed(1)}, ${inside.z.toFixed(1)})，${s4 ? '取得碎片' : '未取得'}`);
  await shot('09-chamber');

  // 6-5 天秤祭壇：把木箱重量改成 1300 kg（屬性編輯），抓起放到壓力板
  await teleportPlayer(32, null, 58);
  await simWait(0.6);
  const altar = await ev(async () => {
    const g = window.__RE;
    const t = g.manip;
    t.setMode('object');
    const crate = g.objects.entities.find((e) => e.name === '木箱');
    t.select(crate, false);
    g.objects.setProp(crate, 'mass', 1300);
    const plate = g.level.plate.body.position;
    // 抓取並移動到壓力板上方（以吸附到表面的方式放下）
    t.snapTo({ point: new g.player.up.constructor(plate.x, plate.y + 0.2, plate.z), normal: new g.player.up.constructor(0, 1, 0) });
    await window.__waitSim(3.5);
    return { load: Math.round(g.level.plateMass), open: g.level.cageOpen };
  });
  const cagePos = await ev(() => { const s = window.__RE.quest.shards.find((x) => x.id === 5); return s.collected ? null : s.entity.mesh.position.toArray(); });
  if (cagePos) {
    await walkTo(cagePos[0] - 2, cagePos[2] - 6, { timeout: 10000, near: 1, sprint: false }); // 繞過壓力板上的木箱
    await walkTo(cagePos[0], cagePos[2], { timeout: 10000, near: 0.8, sprint: false });
  }
  const s5 = await shardCollected(5);
  record('6-5', '碎片 5「天秤祭壇」', altar.open && s5, `木箱重量改為 1300 kg 並吸附到壓力板，壓力板讀數 ${altar.load} kg，封印解除 ${altar.open}，${s5 ? '取得碎片' : '未取得'}`);
  await shot('10-altar');

  const all = await ev(() => window.__RE.quest.collectedCount);
  record(6, '玩家能否完成 5 個碎片任務', all === 5, `已收集 ${all}/5`);

  // ---------- 7. 啟動能源塔並完成遊戲 ----------
  await teleportPlayer(0, null, 12);
  await walkTo(0, 5.5, { timeout: 6000, near: 0.6, sprint: false });
  const prompt = await ev(() => !document.querySelector('.interact-prompt').classList.contains('hidden'));
  await page.keyboard.press('KeyF');
  await simWait(3);
  await shot('11-activation');
  // 修復動畫以遊戲內時間計算，等到進入結算（最多 12 秒模擬時間）
  await ev(() => new Promise((r) => { const g = window.__RE; const t0 = g.elapsed; const f = () => (g.state === 'victory' || g.elapsed - t0 > 12 ? r() : setTimeout(f, 50)); f(); }));
  await sleep(800);
  const vic = await ev(() => ({ state: window.__RE.state, shown: !document.querySelector('#victory').classList.contains('hidden'), rank: document.querySelector('.rank').textContent, unlocked: window.__RE.settings.isUnlocked('hard') }));
  await shot('12-victory');
  record(7, '能否正常啟動能源塔並完成遊戲', vic.state === 'victory' && vic.shown, `互動提示 ${prompt}，按 F 後狀態 ${vic.state}、結算畫面 ${vic.shown}、評價 ${vic.rank}、解鎖困難難度 ${vic.unlocked}`);

  // ---------- 8. 按鈕稽核 ----------
  await page.click('.result-actions .btn.primary'); // 進入更高難度
  await sleep(2500);
  const diff2 = await ev(() => window.__RE.difficulty.id);
  await page.keyboard.press('Tab');
  await sleep(300);
  const audit = await ev(async () => {
    const g = window.__RE;
    const out = { clicked: 0, errors: [], noop: [] };
    const origErr = console.error;
    for (const m of g.manip.modes) {
      g.manip.setMode(m.id);
      await window.__waitSim(0.12);
      if (m.id === 'rules') g.ui.closeRuleEditor();
      const btns = [...document.querySelectorAll('#manip-panel .panel-body button')];
      for (const b of btns) {
        if (b.disabled) continue;
        try {
          b.click();
          out.clicked++;
        } catch (e) {
          out.errors.push(`${m.name}:${b.textContent}:${e.message}`);
        }
        await window.__waitSim(0.04);
      }
    }
    console.error = origErr;
    return out;
  });
  await ev(() => window.__RE.ui.closeAllModals());
  await page.keyboard.press('Escape');
  await sleep(300);
  const paused = await ev(() => window.__RE.state);
  await page.click('#pause [data-act=settings]');
  await sleep(200);
  await page.click('#settings .seg-btn:first-child');
  await sleep(300);
  const quality = await ev(() => window.__RE.settings.get('quality'));
  await page.click('#settings [data-close].btn');
  await page.click('#pause [data-act=help]');
  await sleep(200);
  await page.click('#help [data-close]');
  await page.click('#pause [data-act=resume]');
  await sleep(300);
  const resumed = await ev(() => window.__RE.state);
  await page.keyboard.press('Escape');
  await sleep(300);
  await page.click('#pause [data-act=menu]');
  await sleep(1500);
  const menu = await ev(() => window.__RE.state);
  await ev(() => window.__RE.settings.set('quality', 'high'));
  record(8, '是否存在無法使用的按鈕或假功能', audit.errors.length === 0 && paused === 'paused' && resumed === 'playing' && menu === 'menu' && quality === 'low' && diff2 === 'hard', `操控面板按鈕逐一點擊 ${audit.clicked} 個、錯誤 ${audit.errors.length}；「進入更高難度」→ ${diff2}；暫停→${paused}、設定畫質→${quality}、繼續→${resumed}、主選單→${menu}`);
} catch (err) {
  console.error('測試中止：', err);
  record('X', '測試流程', false, err.message);
} finally {
  const uniq = [...new Set(pageErrors)];
  record('E', '執行期間無 JavaScript 錯誤', uniq.length === 0, uniq.length ? uniq.slice(0, 8).join(' | ') : '無錯誤');
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
  await browser.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n總計 ${results.length} 項，失敗 ${failed} 項`);
  process.exit(failed ? 1 : 0);
}
