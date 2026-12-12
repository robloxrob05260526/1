import './ui/styles.css';
import { Game } from './core/Game.js';
import { UI } from './ui/UI.js';
import { loadAssets } from './core/Assets.js';

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

async function boot() {
  const app = document.getElementById('app');
  const uiRoot = document.getElementById('ui');
  if (!webglAvailable()) {
    uiRoot.innerHTML = '<div class="fatal"><h1>無法啟動 REALITY ERROR</h1><p>你的瀏覽器或裝置不支援 WebGL。請改用最新版 Chrome、Edge、Safari 或 Firefox，並確認已開啟硬體加速。</p></div>';
    return;
  }
  uiRoot.innerHTML = `<div class="boot"><div class="boot-logo">REALITY ERROR</div><div class="boot-sub">失控現實</div><div class="boot-bar"><i></i></div><div class="boot-txt">載入素材中…</div></div>`;
  const bar = uiRoot.querySelector('.boot-bar i');
  const txt = uiRoot.querySelector('.boot-txt');
  const assets = await loadAssets((d, t) => {
    bar.style.width = `${Math.round((d / t) * 100)}%`;
    txt.textContent = `載入素材中… ${d} / ${t}`;
  });
  if (assets.failed.length) console.warn(`${assets.failed.length} 個素材載入失敗，使用備援外觀`);
  try {
    const game = new Game(app);
    uiRoot.innerHTML = '';
    new UI(uiRoot, game);
    game.start();
  } catch (err) {
    console.error(err);
    uiRoot.innerHTML = `<div class="fatal"><h1>啟動失敗</h1><p>${String(err.message).replace(/</g, '&lt;')}</p></div>`;
  }
}

boot();
