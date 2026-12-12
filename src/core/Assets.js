import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// 外部素材載入器。所有素材都來自公開授權來源（見 README「素材來源與授權」）。
// 任何單一素材載入失敗都不會讓遊戲崩潰：對應的系統會退回到內建的備援外觀。
const BASE = './assets/';

const TEXTURES = {
  ground: 'textures/rockyGround_basecolor.jpg',
  groundN: 'textures/rockyGround_normal.jpg',
  rock: 'textures/rock.jpg',
  rockN: 'textures/rockn.jpg',
  tiles: 'textures/floor.jpg',
  tilesN: 'textures/floorn.jpg',
  crate: 'textures/crate.jpg',
  wood: 'textures/wood.jpg',
  ice: 'textures/ice_color.jpg',
  iceN: 'textures/ice_normal.jpg',
  sky: 'sky/moonless_golf_2k.jpg',
};
const COLOR_TEX = new Set(['ground', 'rock', 'tiles', 'crate', 'wood', 'ice', 'sky']);
const MODELS = ['character-soldier', 'column', 'column-damaged', 'statue', 'banner', 'wall', 'wall-gate', 'trophy', 'tree'];
export const SFX = ['jump', 'land', 'shard', 'break', 'fall', 'confirm', 'cancel', 'rotate', 'click', 'select', 'ambience', 'pulse', 'mode', 'glitch', 'error', 'throw', 'grab'];

export const ASSETS = { textures: {}, models: {}, sounds: {}, env: null, failed: [] };

export async function loadAssets(onProgress = () => {}) {
  const jobs = [];
  const texLoader = new THREE.TextureLoader();
  for (const [k, p] of Object.entries(TEXTURES)) {
    jobs.push(() =>
      texLoader.loadAsync(BASE + p).then((t) => {
        t.colorSpace = COLOR_TEX.has(k) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        if (k !== 'sky') {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = 4;
        }
        ASSETS.textures[k] = t;
      })
    );
  }
  const gltf = new GLTFLoader();
  // 內嵌貼圖改用 <img> 載入（blob: 圖片），避免部分主機的 CSP 擋下 fetch(blob:)
  gltf.register((parser) => {
    parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
    return { name: 'RE_image_textures' };
  });
  for (const m of MODELS) {
    jobs.push(() =>
      // 模型以 base64 GLB 存在 .json 中（見 tools/pack-models.mjs）
      fetch(`${BASE}models/${m}.json`)
        .then((r) => {
          if (!r.ok) throw new Error(r.status);
          return r.json();
        })
        .then((j) => {
          const bin = atob(j.glb);
          const buf = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
          return gltf.parseAsync(buf.buffer, '');
        })
        .then((g) => {
        g.scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        ASSETS.models[m] = { scene: g.scene, animations: g.animations };
      })
    );
  }
  for (const s of SFX) {
    jobs.push(() =>
      fetch(`${BASE}sfx/${s}.mp3`)
        .then((r) => {
          if (!r.ok) throw new Error(r.status);
          return r.arrayBuffer();
        })
        .then((b) => (ASSETS.sounds[s] = b))
    );
  }
  let done = 0;
  const total = jobs.length;
  onProgress(0, total);
  // 同時最多 6 個請求，避免手機網路塞車
  const queue = jobs.map((j, i) => ({ j, i }));
  const worker = async () => {
    while (queue.length) {
      const { j, i } = queue.shift();
      try {
        await j();
      } catch (err) {
        ASSETS.failed.push(i);
        console.warn('素材載入失敗', i, err);
      }
      done++;
      onProgress(done, total);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  // 環境光照：沿用夜空全景（Poly Haven，CC0）做為反射來源
  if (ASSETS.textures.sky) {
    const env = ASSETS.textures.sky.clone();
    env.mapping = THREE.EquirectangularReflectionMapping;
    env.needsUpdate = true;
    ASSETS.env = env;
  }
  return ASSETS;
}

/** 複製一個模型（含骨架）。 */
export function cloneModel(name) {
  const m = ASSETS.models[name];
  if (!m) return null;
  return m.scene.clone(true);
}

/** 取得一份可設定獨立 repeat 的貼圖複本（共用影像資料）。 */
export function texRepeat(key, rx, ry = rx) {
  const t = ASSETS.textures[key];
  if (!t) return null;
  const c = t.clone();
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}
