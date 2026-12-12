import './ui/styles.css';
import { Game } from './core/Game.js';
import { UI } from './ui/UI.js';

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

function boot() {
  const app = document.getElementById('app');
  const uiRoot = document.getElementById('ui');
  if (!webglAvailable()) {
    uiRoot.innerHTML = '<div class="fatal"><h1>無法啟動 REALITY ERROR</h1><p>你的瀏覽器或裝置不支援 WebGL。請改用最新版 Chrome、Edge 或 Firefox，並確認已開啟硬體加速。</p></div>';
    return;
  }
  try {
    const game = new Game(app);
    new UI(uiRoot, game);
    game.start();
  } catch (err) {
    console.error(err);
    uiRoot.innerHTML = `<div class="fatal"><h1>啟動失敗</h1><p>${String(err.message).replace(/</g, '&lt;')}</p></div>`;
  }
}

boot();
