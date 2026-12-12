// 從 @iconify-json/game-icons（game-icons.net，CC BY 3.0）擷取遊戲用到的圖示，產生 src/ui/icons.js。
// 用法：node tools/build-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const set = JSON.parse(readFileSync(require.resolve('@iconify-json/game-icons/icons.json'), 'utf8'));

const MAP = {
  'mode-object': 'grab',
  'mode-gravity': 'gravitation',
  'mode-terrain': 'peaks',
  'mode-time': 'sands-of-time',
  'mode-space': 'magic-portal',
  'mode-energy': 'lightning-trio',
  'mode-rules': 'rule-book',
  energy: 'power-lightning',
  gravity: 'weight',
  time: 'stopwatch',
  rules: 'scroll-unfurled',
  shard: 'cut-diamond',
  tower: 'stone-tower',
  play: 'play-button',
  help: 'help',
  settings: 'cog',
  pause: 'pause-button',
  quest: 'checklist',
  panel: 'settings-knobs',
  jump: 'jump-across',
  grab: 'grab',
  throw: 'throwing-ball',
  snap: 'magnet',
  pull: 'pull',
  push: 'push',
  rotate: 'clockwise-rotation',
  reset: 'return-arrow',
  platform: 'floating-platforms',
  rewind: 'fast-backward-button',
  portal: 'portal',
  region: 'targeting',
  inject: 'energise',
  orb: 'orb-wand',
  field: 'vortex',
  transfer: 'lightning-frequency',
  check: 'check-mark',
  cancel: 'cancel',
  lock: 'padlock',
  trophy: 'trophy-cup',
  fullscreen: 'expand',
  restart: 'anticlockwise-rotation',
  unstuck: 'position-marker',
  exit: 'exit-door',
  primary: 'crosshair',
  secondary: 'target-arrows',
  zoom: 'resize',
  sprint: 'boot-stomp',
  down: 'falling',
  interact: 'crystal-bars',
  timer: 'hourglass',
};

const out = {};
for (const [k, name] of Object.entries(MAP)) {
  const ic = set.icons[name];
  if (!ic) throw new Error('找不到圖示 ' + name);
  out[k] = ic.body;
}
const w = set.width || 512;
const src = `// 自動產生（tools/build-icons.mjs）。圖示來源：game-icons.net（CC BY 3.0，作者 Lorc、Delapouite 等），經 @iconify-json/game-icons 取得。
const BODIES = ${JSON.stringify(out, null, 0)};
export const ICON_NAMES = Object.keys(BODIES);
/** 回傳內嵌 SVG 字串。 */
export function icon(name, cls = '') {
  const b = BODIES[name];
  if (!b) return '';
  return \`<svg class="ico \${cls}" viewBox="0 0 ${w} ${w}" aria-hidden="true">\${b}</svg>\`;
}
`;
writeFileSync(new URL('../src/ui/icons.js', import.meta.url), src);
console.log('icons:', Object.keys(out).length, 'bytes:', src.length);
