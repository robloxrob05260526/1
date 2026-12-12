import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CONFIG } from './config.js';
import { EventBus } from './EventBus.js';
import { Input } from './Input.js';
import { Settings } from './Settings.js';
import { Physics } from '../world/Physics.js';
import { Terrain } from '../world/Terrain.js';
import { ZoneManager } from '../world/Zones.js';
import { Level, heightFn } from '../world/Level.js';
import { ObjectManager } from '../objects/ObjectManager.js';
import { Player } from '../player/Player.js';
import { CameraRig } from '../player/CameraRig.js';
import { ManipTool } from '../manip/ManipTool.js';
import { TimeSystem } from '../systems/TimeSystem.js';
import { SpaceSystem } from '../systems/SpaceSystem.js';
import { EnergySystem } from '../systems/EnergySystem.js';
import { RuleSystem } from '../systems/RuleSystem.js';
import { QuestSystem } from '../systems/QuestSystem.js';
import { TerrainOps } from '../systems/TerrainOps.js';
import { Effects } from '../systems/Effects.js';
import { AudioSystem } from '../systems/AudioSystem.js';
import { ASSETS } from './Assets.js';
import { GlitchSystem } from '../systems/GlitchSystem.js';
import { applyEntityDynamics } from '../systems/EntityDynamics.js';

// 天空：Poly Haven「Moonless Golf」夜空全景（CC0）。世界崩壞時染成紫色並扭曲，修復後恢復自然色調。
const skyVS = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z = gl_Position.w; }`;
const skyFS = `uniform float uTime; uniform float uStable; uniform sampler2D uMap; uniform float uHasMap; varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float wob = (1.0-uStable) * 0.004 * sin(d.y*40.0 + uTime*1.5);
  vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5 + wob, asin(clamp(d.y,-1.0,1.0)) / 3.1415926 + 0.5);
  vec3 tex = texture2D(uMap, uv).rgb;
  vec3 base = mix(vec3(0.05,0.04,0.1), vec3(0.2,0.1,0.3), smoothstep(-0.2,0.5,d.y));
  vec3 col = mix(base, tex, uHasMap);
  vec3 broken = col * vec3(1.15, 0.7, 1.6) * 1.5 + vec3(0.05, 0.0, 0.09);
  vec3 calm = col * vec3(1.0, 1.05, 1.2) * 1.8 + vec3(0.02, 0.04, 0.08);
  gl_FragColor = vec4(mix(broken, calm, uStable), 1.0);
  #include <colorspace_fragment>
}`;

// 遊戲核心：建立渲染、世界與所有系統，並驅動主迴圈與狀態機。
export class Game {
  constructor(container) {
    this.container = container;
    this.bus = new EventBus();
    this.settings = new Settings(this.bus);
    this.state = 'menu';
    this.elapsed = 0;
    this.clock = new THREE.Timer();
    this.fps = 60;
    this.frameMs = 0;
    this.renderQuality = 2;
    this.difficulty = CONFIG.difficulties.normal;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    // 環境光照：Poly Haven HDRI 經 PMREM 預濾波，讓金屬／冰／水晶有真實反射
    if (ASSETS.env) {
      try {
        const pm = new THREE.PMREMGenerator(this.renderer);
        this.envMap = pm.fromEquirectangular(ASSETS.env).texture;
        pm.dispose();
      } catch (err) {
        console.warn('環境貼圖建立失敗', err);
      }
    }
    this.canvas = this.renderer.domElement;
    this.camera = new THREE.PerspectiveCamera(this.settings.get('fov'), 1, 0.1, 900);
    this.input = new Input(this.canvas, this.bus);
    this.audio = new AudioSystem(this.bus, this.settings);
    this.stats = { manipulations: 0, rulesCreated: 0, chainMax: 0 };

    window.addEventListener('resize', () => this.resize());
    this.bus.on('settings:changed', ({ key }) => {
      if (key === 'quality') this.applyQuality();
      if (key === 'fov') {
        this.camera.fov = this.settings.get('fov');
        this.camera.updateProjectionMatrix();
      }
    });
    this.bus.on('gravity:changed', () => this.camRig && (this.camRig.shake = Math.max(this.camRig.shake, 0.25)));

    this.buildWorld();
    this.applyQuality();
    this.resize();
    window.__RE = this; // 方便自動化測試與除錯
  }

  // ---------- 世界建立 / 重建 ----------
  buildWorld() {
    this.disposeWorld();
    this.worldSubs = [];
    const scene = new THREE.Scene();
    this.scene = scene;
    scene.fog = new THREE.FogExp2(0x1a1230, 0.0075);
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(600, 32, 16),
      new THREE.ShaderMaterial({ vertexShader: skyVS, fragmentShader: skyFS, uniforms: { uTime: { value: 0 }, uStable: { value: 0 }, uMap: { value: ASSETS.textures.sky || null }, uHasMap: { value: ASSETS.textures.sky ? 1 : 0 } }, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    sky.renderOrder = -1;
    scene.add(sky);
    this.sky = sky;
    if (this.envMap) {
      scene.environment = this.envMap;
      scene.environmentIntensity = 0.9;
    }
    this.hemi = new THREE.HemisphereLight(0x9fb8ff, 0x2a1838, 0.9);
    scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffe8d0, 2.4);
    sun.position.set(40, 80, 30);
    sun.castShadow = true;
    sun.shadow.camera.left = -45;
    sun.shadow.camera.right = 45;
    sun.shadow.camera.top = 45;
    sun.shadow.camera.bottom = -45;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 220;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);
    this.sun = sun;
    const rim = new THREE.DirectionalLight(0x9a6bff, 0.8);
    rim.position.set(-50, 30, -60);
    scene.add(rim);

    this.physics = new Physics(this.bus);
    this.zones = new ZoneManager(scene, this.bus);
    this.physics.zones = this.zones;
    this.objects = new ObjectManager(scene, this.physics, this.bus);
    this.effects = new Effects(scene);
    this.terrain = new Terrain(scene, this.physics, heightFn);
    this.terrain.onModified = (x, z, r) => this.terrainOps?.liftBodies(x, z, r);
    this.player = new Player(scene, this.physics, this.bus);
    // 重力轉向時抑制玩家原本的速度，讓玩家能穩定地「落」到新的地面上
    this.on('gravity:changed', () => this.player.body.velocity.scale(0.3, this.player.body.velocity));
    this.camRig = new CameraRig(this.camera, this.physics);
    this.camRig.colliders = () => {
      const list = [this.terrain.mesh];
      for (const e of this.objects.entities) if (!e.isDynamic && e.mesh.visible && e.material && !e.tags.has('phaseglass')) list.push(e.mesh);
      return list;
    };
    this.time = new TimeSystem(this);
    this.space = new SpaceSystem(this);
    this.energy = new EnergySystem(this);
    this.terrainOps = new TerrainOps(this);
    this.quest = new QuestSystem(this);
    this.rules = new RuleSystem(this);
    this.manip = new ManipTool(this);
    this.level = new Level(this);
    this.level.build();
    this.glitch = new GlitchSystem(this, this.difficulty);
    this.player.setPosition(new THREE.Vector3(0, this.terrain.heightAt(0, 24) + 2, 24));
    this.player.lastSafe.set(0, this.terrain.heightAt(0, 24) + 1, 24);
    this.player.regenMul = this.difficulty.regenMul;
    this.camRig.yaw = 0;
    this.stats = { manipulations: 0, rulesCreated: 0, chainMax: 0, start: 0 };
    this.elapsed = 0;
    this.cleanupTimer = 0;
    if (this.composer) this.setupComposer();
    this.bus.emit('world:built');
  }

  disposeWorld() {
    if (!this.scene) return;
    this.manip?.tx && (this.manip.tx.current = null);
    this.scene.traverse((o) => {
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose?.();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
        m.map?.dispose?.();
        m.dispose?.();
      });
    });
    // 解除上一個世界的事件監聽，避免重建後重複觸發
    for (const off of this.worldSubs || []) off();
    this.worldSubs = [];
  }

  /** 世界內系統的事件訂閱（世界重建時自動解除）。 */
  on(name, fn) {
    const off = this.bus.on(name, fn);
    this.worldSubs.push(off);
    return off;
  }

  // ---------- 畫質 ----------
  applyQuality() {
    const q = this.settings.get('quality');
    this.renderQuality = q === 'low' ? 0 : q === 'medium' ? 1 : 2;
    const pr = Math.min(window.devicePixelRatio || 1, [1, 1.5, 2][this.renderQuality]);
    this.renderer.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = this.renderQuality > 0;
    this.sun.castShadow = this.renderQuality > 0;
    const size = this.renderQuality === 2 ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.effects.quality = [0.4, 0.7, 1][this.renderQuality];
    if (this.renderQuality > 0) this.setupComposer();
    else this.composer = null;
    this.resize();
  }

  setupComposer() {
    const size = this.renderer.getSize(new THREE.Vector2());
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55, 0.5, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.setSize(size.x, size.y);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
  }

  // ---------- 狀態 ----------
  isPlaying() {
    return this.state === 'playing';
  }

  startGame(diffId = 'normal') {
    this.difficulty = CONFIG.difficulties[diffId] || CONFIG.difficulties.normal;
    this.buildWorld();
    this.state = 'playing';
    this.input.enabled = true;
    this.stats.start = performance.now();
    this.audio.ensure();
    this.audio.setStabilized(false);
    this.bus.emit('game:started', this.difficulty);
    this.bus.emit('toast', { text: `進入崩壞世界（${this.difficulty.name}）：收集 5 個現實碎片`, kind: 'info' });
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.keys.clear();
    this.manip.buttons.clear();
    this.bus.emit('game:paused');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.input.enabled = true;
    this.clock.update();
    this.bus.emit('game:resumed');
  }

  toMenu() {
    this.state = 'menu';
    this.input.enabled = false;
    this.input.exitLock();
    this.buildWorld();
    this.bus.emit('game:menu');
  }

  onVictory() {
    if (this.state !== 'playing') return;
    const seconds = (performance.now() - this.stats.start) / 1000;
    this.state = 'victory';
    this.input.enabled = false;
    this.input.exitLock();
    this.audio.setStabilized(true);
    const order = ['normal', 'hard', 'chaos'];
    const next = order[order.indexOf(this.difficulty.id) + 1];
    const prog = this.settings.progress;
    if (!prog.cleared.includes(this.difficulty.id)) prog.cleared.push(this.difficulty.id);
    const best = prog.bestTimes[this.difficulty.id];
    const isBest = !best || seconds < best;
    if (isBest) prog.bestTimes[this.difficulty.id] = Math.round(seconds);
    let unlocked = null;
    if (next && !this.settings.isUnlocked(next)) {
      this.settings.unlock(next);
      unlocked = CONFIG.difficulties[next];
    }
    this.settings.saveProgress();
    const par = { normal: 900, hard: 1000, chaos: 650 }[this.difficulty.id];
    const ratio = seconds / par;
    const rank = ratio < 0.4 ? 'S' : ratio < 0.7 ? 'A' : ratio < 1 ? 'B' : 'C';
    this.bus.emit('game:victory', {
      seconds,
      isBest,
      rank,
      difficulty: this.difficulty,
      next: next ? CONFIG.difficulties[next] : null,
      unlocked,
      stats: { ...this.stats },
      rules: this.rules.rules.length,
    });
  }

  onDefeat() {
    if (this.state !== 'playing') return;
    this.state = 'defeat';
    this.input.enabled = false;
    this.input.exitLock();
    this.bus.emit('game:defeat', { shards: this.quest.collectedCount });
  }

  // ---------- 主迴圈 ----------
  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      this.clock.update();
      const dt = Math.min(this.clock.getDelta(), 0.1);
      try {
        const t0 = performance.now();
        this.frame(dt);
        this.frameMs = this.frameMs * 0.9 + (performance.now() - t0) * 0.1;
      } catch (err) {
        console.error(err);
        if (!this._errShown) {
          this._errShown = true;
          this.bus.emit('toast', { text: '發生錯誤：' + err.message, kind: 'warn' });
        }
      }
    };
    loop();
  }

  controls() {
    const i = this.input;
    const tm = Math.hypot(i.moveX, i.moveY);
    return {
      forward: (i.down('KeyW') || i.down('ArrowUp') ? 1 : 0) - (i.down('KeyS') || i.down('ArrowDown') ? 1 : 0) + i.moveY,
      strafe: (i.down('KeyD') || i.down('ArrowRight') ? 1 : 0) - (i.down('KeyA') || i.down('ArrowLeft') ? 1 : 0) + i.moveX,
      jump: i.justPressed('Space'),
      jumpHeld: i.down('Space'),
      crouch: i.down('KeyC') || i.down('ControlLeft'),
      sprint: i.down('ShiftLeft') || i.down('ShiftRight') || tm > 0.92,
    };
  }

  frame(dt) {
    this.fps = this.fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    const playing = this.state === 'playing';
    const simulate = playing || this.state === 'menu' || this.state === 'victory';
    if (playing) {
      const m = this.input.consumeMouse();
      const s = 0.0022 * this.settings.get('sensitivity');
      this.camRig.addLook(m.x * s, m.y * s * (this.settings.get('invertY') ? -1 : 1));
      this.manip.update(dt);
      if (this.input.justPressed('KeyF')) this.quest.tryActivate();
      // 倒流（按住 R）
      if (this.input.down('KeyR')) {
        if (!this.time.rewinding) this.time.startRewind(this.manip.selection);
      } else if (this.time.rewinding && !this._buttonRewind) this.time.stopRewind();
    } else {
      this.input.consumeMouse();
    }
    if (simulate) {
      this.elapsed += dt;
      this.rules.update(dt);
      const ctrl = playing ? this.controls() : { forward: 0, strafe: 0 };
      if (ctrl.jump) this.player.jumpBuffer = 0.25;
      let first = true;
      this.physics.step(
        dt,
        (h) => {
          this.player.fixedUpdate(h, first ? ctrl : { ...ctrl, jump: false }, this.camRig);
          first = false;
          applyEntityDynamics(this, h);
          this.manip.fixedUpdate(h);
          this.energy.fixedUpdate(h);
          this.space.checkPortals();
        },
        () => {}
      );
      this.time.record(dt);
      this.time.update(dt);
      this.energy.update(dt);
      this.space.update(dt);
      this.zones.update(dt);
      this.level.update(dt);
      if (playing) {
        this.quest.update(dt);
        this.glitch.update(dt);
      }
      this.cleanupTimer += dt;
      if (this.cleanupTimer > 0.5) {
        this.cleanupTimer = 0;
        this.objects.cleanup((e) => this.onEntityLost(e));
      }
    }
    this.effects.update(dt);
    this.terrain.refreshVisual();
    this.objects.updateVisuals(dt);
    this.player.updateVisual(dt, this.camRig.forward);
    if (this.state === 'menu' || this.state === 'victory' || this.state === 'defeat') this.menuCamera(dt);
    else this.camRig.update(dt, this.player);
    // 影子跟隨玩家
    const pp = this.player.position;
    this.sun.position.set(pp.x + 40, pp.y + 80, pp.z + 30);
    this.sun.target.position.set(pp.x, pp.y, pp.z);
    this.sky.material.uniforms.uTime.value = this.elapsed;
    const stableTarget = this.quest.state === 'done' ? 1 : this.quest.state === 'activating' ? 0.5 : 0;
    const u = this.sky.material.uniforms.uStable;
    u.value += (stableTarget - u.value) * Math.min(1, dt * 0.6);
    this.scene.fog.color.setRGB(0.1 + u.value * 0.5, 0.07 + u.value * 0.6, 0.19 + u.value * 0.7);
    this.scene.fog.density = 0.0075 - u.value * 0.004;
    this.ui?.update(dt);
    this.input.endFrame();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  menuCamera(dt) {
    const t = this.elapsed * 0.05;
    this.camera.position.set(Math.cos(t) * 55, 26, Math.sin(t) * 55);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 10, 0);
  }

  onEntityLost(e) {
    if (e.broken) return;
    if (e.kind === 'shard') {
      e.body.position.copy(e.userData.anchor);
      return;
    }
    if (e.spawned || e.kind === 'fragment') {
      this.objects.remove(e);
      return;
    }
    // 關卡物體回到原位，避免任務卡死
    e.body.position.set(e.home.x, e.home.y + 0.5, e.home.z);
    e.body.quaternion.set(e.homeQuat.x, e.homeQuat.y, e.homeQuat.z, e.homeQuat.w);
    e.body.velocity.setZero();
    e.body.angularVelocity.setZero();
    this.effects.burst(e.home, 0x3ee8ff, 20, 3);
  }
}
