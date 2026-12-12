import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { renderControls, el, esc } from './Controls.js';
import { PropertyPanel } from './PropertyPanel.js';
import { RuleEditor } from './RuleEditor.js';
import { dirName } from '../manip/modes/shared.js';
import { icon } from './icons.js';
import { MODE_ACTIONS } from './modeActions.js';
import { TouchControls } from './TouchControls.js';
import { Tutorial } from './Tutorial.js';
import { QUALITY_LEVELS } from '../core/Game.js';
import { SHARD_GUIDES, TOWER_GUIDE, stepText } from './guides.js';

const fmtTime = (s) => {
  s = Math.max(0, Math.floor(s));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const HELP_HTML = `
<div class="help-grid">
  <section><h3>基本移動</h3>
    <dl><dt>W A S D</dt><dd>移動</dd><dt>滑鼠</dt><dd>轉動視角</dd><dt>空白鍵</dt><dd>跳躍／無重力時上升</dd><dt>C</dt><dd>無重力時下降</dd><dt>Shift</dt><dd>衝刺</dd><dt>F</dt><dd>與能源塔互動</dd></dl>
  </section>
  <section><h3>介面</h3>
    <dl><dt>Tab</dt><dd>切換游標模式（開啟操控面板與屬性面板）</dd><dt>1 – 7</dt><dd>切換操控模式</dd><dt>L</dt><dd>規則編輯器</dd><dt>J</dt><dd>任務進度</dd><dt>Esc</dt><dd>暫停</dd><dt>滾輪</dt><dd>鏡頭距離／抓取距離／筆刷大小</dd></dl>
  </section>
  <section><h3>操控模式</h3>
    <dl>
      <dt>1 物體</dt><dd>左鍵選取（Shift 多選）、E 抓取、Q 投擲、V/B 拉推、G 吸附、Z/X 旋轉</dd>
      <dt>2 重力</dt><dd>左鍵：重力指向瞄準的表面（可沿牆行走）；右鍵：局部重力／無重力區域</dd>
      <dt>3 地形</dt><dd>抬升、降低、山丘、深坑、平台、破壞、重建；P 建立浮空平台</dd>
      <dt>4 時間</dt><dd>左鍵暫停物體、右鍵時間區域、按住 R 倒流、面板調整全域時間</dd>
      <dt>5 空間</dt><dd>左右鍵放置成對傳送門、T 選取區域後移動／旋轉整個空間</dd>
      <dt>6 能量</dt><dd>左鍵脈衝、按住右鍵吸收、X 注入、G 能量球、H 能量場、T 轉移</dd>
      <dt>7 規則</dt><dd>組合「條件 → 效果」創造新的世界規則，並可存成組合</dd>
    </dl>
  </section>
  <section><h3>觸控操作（手機／平板）</h3>
    <dl><dt>左半邊拖曳</dt><dd>虛擬搖桿移動（推到底＝衝刺）</dd><dt>右半邊拖曳</dt><dd>轉動視角</dd><dt>輕點畫面</dt><dd>對準星執行主要動作</dd><dt>右下按鈕</dt><dd>跳躍、主要／次要動作，上方一排是目前模式的專屬動作</dd><dt>右上按鈕</dt><dd>任務、操控面板、暫停</dd></dl>
  </section>
  <section><h3>目標</h3>
    <p>世界中央的能源塔正在崩壞。前往北、東、南、西、東南五個試煉區，運用操控能力取得 5 個現實碎片，再回到能源塔按 F 完成修復。每個試煉都有多種解法——自由組合你的能力。</p>
  </section>
</div>`;

// 所有畫面與 HUD。UI 只透過 game 的公開方法與事件溝通。
// 版面為響應式：桌機（滑鼠＋鍵盤）與觸控裝置（手機／平板，橫向）各有適合的配置。
const isTouchDevice = () => {
  try {
    return window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !window.matchMedia('(pointer: fine)').matches);
  } catch {
    return false;
  }
};

export class UI {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.cursorMode = false;
    this.dockOpen = false;
    this.dockTab = 'manip';
    this.questOpen = false;
    this.expectUnlock = false;
    this.modal = null;
    this.toastTimer = 0;
    this.slowTimer = 0;
    game.ui = this;
    root.innerHTML = this.template();
    this.$ = (s) => root.querySelector(s);
    this.setTouch(isTouchDevice());
    window.addEventListener('touchstart', () => !this.touch && this.setTouch(true), { passive: true, once: true });
    this.bindMenu();
    this.buildHUD();
    this.propPanel = new PropertyPanel(this.$('#prop-panel'), game);
    this.ruleEditor = new RuleEditor(this.$('#rule-editor'), game);
    this.touchCtl = new TouchControls(this.$('#touch'), game, this);
    this.tutorial = new Tutorial(this.$('#hud'), game, this);
    this.guideSeen = new Set();
    this.guideKey = null;
    this.buildSettings();
    this.bindEvents();
    this.show('menu');
    this.rebuildManipPanel();
  }

  setTouch(on) {
    this.touch = on;
    this.game.input.touch = on;
    document.body.classList.toggle('touch', on);
    this.guideKey = null; // 觸控／桌機的步驟文字不同，重新產生
    this.game.applyQuality?.();
  }

  template() {
    return `
    <div id="menu" class="screen menu">
      <div class="menu-inner">
        <div class="logo" data-text="REALITY ERROR">REALITY ERROR</div>
        <div class="logo-sub">失控現實</div>
        <p class="tagline">改寫物理、重塑地形、扭曲時空，在崩壞中修復世界。</p>
        <nav class="menu-nav">
          <button class="menu-btn primary" data-act="start">${icon('play')}<span>開始遊戲<small>選擇世界難度</small></span></button>
          <button class="menu-btn" data-act="help">${icon('help')}<span>操作說明<small>按鍵、觸控與操控模式</small></span></button>
          <button class="menu-btn" data-act="settings">${icon('settings')}<span>設定<small>畫質、音量、操作</small></span></button>
          <button class="menu-btn fs-btn" data-act="fullscreen">${icon('fullscreen')}<span>全螢幕<small>手機建議開啟</small></span></button>
        </nav>
        <div class="menu-foot">v1.1・原創作品・支援鍵盤滑鼠與觸控</div>
      </div>
    </div>
    <div id="difficulty" class="screen menu">
      <div class="menu-inner wide">
        <h1 class="screen-title">選擇世界</h1>
        <div class="diff-cards"></div>
        <div class="btn-row center"><button class="btn ghost" data-act="back">返回</button></div>
      </div>
    </div>
    <div id="hud" class="hidden">
      <div id="touch"></div>
      <div class="hud-tl">
        <div class="quest-card" data-act="quest-toggle" role="button" tabindex="0">
          <div class="qc-head"><span class="qc-label">${icon('quest')}任務</span><span class="qc-diff"></span><span class="qc-timer"></span></div>
          <div class="qc-title"></div>
          <div class="qc-pips"></div>
          <div class="qc-ability hidden"></div>
          <div class="qc-more">
            <div class="qc-detail"></div>
            <div class="qc-goal"></div>
            <ol class="qc-steps"></ol>
          </div>
          <div class="qc-toggle"></div>
        </div>
      </div>
      <div class="hud-tr">
        <div class="stats">
          <div class="chip chip-energy" title="能量">${icon('energy')}<div class="bar"><i></i></div><b class="energy-val"></b></div>
          <div class="chip" title="重力">${icon('gravity')}<span class="grav-ind"><i></i></span><b class="grav-val"></b></div>
          <div class="chip" title="時間">${icon('time')}<b class="time-val"></b></div>
          <div class="chip" title="生效中的規則">${icon('rules')}<b class="rules-val"></b></div>
        </div>
        <div class="hud-btns">
          <button class="hbtn" data-act="quest" title="任務進度 (J)">${icon('quest')}</button>
          <button class="hbtn" data-act="dock" title="操控面板 (Tab)">${icon('panel')}</button>
          <button class="hbtn" data-act="pause" title="暫停 (Esc)">${icon('pause')}</button>
        </div>
      </div>
      <div class="fps hidden"></div>
      <div class="crosshair"><i></i></div>
      <div class="target-label"></div>
      <div class="interact-prompt hidden"></div>
      <div class="waypoint"><div class="wp-icon">${icon('shard')}</div><div class="wp-dist"></div></div>
      <div class="toasts"></div>
      <div class="tx-bar hidden"><span class="tx-label"></span><button class="btn primary tx-ok">${icon('check')}確認</button><button class="btn tx-cancel">${icon('cancel')}取消</button></div>
      <div class="key-hints"></div>
      <div class="toolbar"></div>
      <div class="rewind-overlay"><span>${icon('rewind')}時間倒流</span></div>
      <div class="glitch-overlay"></div>
    </div>
    <aside id="dock" class="hidden">
      <div class="dock-tabs">
        <button class="dock-tab" data-tab="manip">${icon('panel')}世界操控</button>
        <button class="dock-tab" data-tab="prop">${icon('mode-object')}物體屬性</button>
        <button class="icon-btn" data-act="dock" title="關閉 (Tab)">${icon('cancel')}</button>
      </div>
      <section id="manip-panel" class="side-panel">
        <header><div class="panel-title">世界操控</div><div class="mode-tabs"></div></header>
        <div class="panel-body"></div>
      </section>
      <section id="prop-panel" class="side-panel">
        <header><div class="panel-title">物體屬性</div></header>
        <div class="panel-body"></div>
      </section>
    </aside>
    <div id="rule-editor" class="modal hidden"></div>
    <div id="quest-panel" class="modal hidden">
      <div class="modal-card">
        <header class="modal-head"><div><h2>任務進度</h2><p class="qp-sub"></p></div><button class="icon-btn close" data-close>${icon('cancel')}</button></header>
        <div class="qp-list"></div>
      </div>
    </div>
    <div id="pause" class="modal hidden">
      <div class="modal-card narrow pause-card">
        <h2>已暫停</h2>
        <nav class="menu-nav">
          <button class="menu-btn primary" data-act="resume">${icon('play')}<span>繼續遊戲</span></button>
          <button class="menu-btn" data-act="tutorial">${icon('quest')}<span>重新播放新手教學</span></button>
          <button class="menu-btn" data-act="help">${icon('help')}<span>操作說明</span></button>
          <button class="menu-btn" data-act="settings">${icon('settings')}<span>設定</span></button>
          <button class="menu-btn" data-act="unstuck">${icon('unstuck')}<span>回到安全位置</span></button>
          <button class="menu-btn" data-act="restart">${icon('restart')}<span>重新開始</span></button>
          <button class="menu-btn" data-act="menu">${icon('exit')}<span>回到主選單</span></button>
        </nav>
      </div>
    </div>
    <div id="settings" class="modal hidden">
      <div class="modal-card">
        <header class="modal-head"><div><h2>設定</h2><p>設定會自動儲存</p></div><button class="icon-btn close" data-close>${icon('cancel')}</button></header>
        <div class="settings-body"></div>
        <div class="btn-row"><button class="btn" data-act="reset-settings">恢復預設</button><button class="btn primary" data-close>完成</button></div>
      </div>
    </div>
    <div id="help" class="modal hidden">
      <div class="modal-card wide">
        <header class="modal-head"><div><h2>操作說明</h2><p>所有操控都會真實改變物理，而且可以互相組合。</p></div><button class="icon-btn close" data-close>${icon('cancel')}</button></header>
        ${HELP_HTML}
      </div>
    </div>
    <div id="victory" class="screen result hidden">
      <div class="result-inner">
        <div class="result-kicker">${icon('tower')}能源塔修復完成</div>
        <h1 class="result-title">現實已恢復穩定</h1>
        <div class="rank"></div>
        <div class="result-stats"></div>
        <div class="rewards"></div>
        <div class="btn-row center result-actions"></div>
      </div>
    </div>
    <div id="defeat" class="screen result defeat hidden">
      <div class="result-inner">
        <div class="result-kicker">世界穩定度歸零</div>
        <h1 class="result-title">現實崩潰</h1>
        <p class="defeat-text"></p>
        <div class="btn-row center"><button class="btn primary" data-act="retry">再試一次</button><button class="btn" data-act="menu">回到主選單</button></div>
      </div>
    </div>
    <div class="rotate-hint">${icon('restart')}<b>請將裝置轉為橫向</b><small>REALITY ERROR 需要橫向畫面遊玩</small></div>
    <div id="loading" class="screen hidden"><div class="spinner"></div></div>`;
  }

  // ---------- 畫面切換 ----------
  show(id) {
    for (const s of ['menu', 'difficulty', 'victory', 'defeat']) this.$('#' + s).classList.toggle('hidden', s !== id);
    const inGame = id === 'hud';
    this.$('#hud').classList.toggle('hidden', !inGame);
    if (!inGame) {
      this.setCursorMode(false, true);
      this.closeAllModals();
      this.touchCtl?.reset();
    }
    if (id === 'difficulty') this.renderDifficulty();
  }

  openModal(id) {
    const m = this.$('#' + id);
    if (!m) return;
    m.classList.remove('hidden');
    this.modalStack = this.modalStack || [];
    if (!this.modalStack.includes(id)) this.modalStack.push(id);
    this.game.bus.emit('sfx', 'click');
  }

  closeModal(id) {
    this.$('#' + id)?.classList.add('hidden');
    this.modalStack = (this.modalStack || []).filter((x) => x !== id);
  }

  closeAllModals() {
    for (const id of ['rule-editor', 'quest-panel', 'pause', 'settings', 'help']) this.closeModal(id);
  }

  topModal() {
    return this.modalStack?.[this.modalStack.length - 1];
  }

  bindMenu() {
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act],[data-close]');
      if (!btn) return;
      if (btn.hasAttribute('data-close')) {
        const modal = btn.closest('.modal');
        if (modal) this.closeModal(modal.id);
        this.game.bus.emit('sfx', 'click');
        return;
      }
      this.game.audio.ensure();
      this.game.bus.emit('sfx', 'click');
      const act = btn.dataset.act;
      switch (act) {
        case 'start':
          this.show('difficulty');
          break;
        case 'back':
          this.show('menu');
          break;
        case 'help':
          this.openModal('help');
          break;
        case 'settings':
          this.openModal('settings');
          break;
        case 'resume':
          this.resumeGame();
          break;
        case 'unstuck':
          this.game.player.respawn();
          this.game.physics.setGlobalGravity(this.game.physics.globalGravity.clone().set(0, -CONFIG.physics.defaultGravity, 0));
          this.resumeGame();
          break;
        case 'restart':
          this.startGame(this.game.difficulty.id);
          break;
        case 'retry':
          this.startGame(this.game.difficulty.id);
          break;
        case 'menu':
          this.closeAllModals();
          this.game.toMenu();
          this.show('menu');
          break;
        case 'fullscreen':
          this.toggleFullscreen();
          break;
        case 'quest-toggle':
          this.setQuestOpen(!this.questOpen);
          break;
        case 'guide-mode':
          this.game.manip.setMode(btn.dataset.mode);
          break;
        case 'tutorial':
          this.resumeGame();
          this.tutorial.start();
          break;
        case 'quest':
          if (this.topModal() === 'quest-panel') this.closeModal('quest-panel');
          else {
            this.renderQuestPanel();
            this.openModal('quest-panel');
          }
          break;
        case 'dock':
          this.setCursorMode(!this.dockOpen);
          break;
        case 'pause':
          this.pauseGame();
          break;
        case 'reset-settings':
          this.game.settings.reset();
          this.buildSettings();
          break;
        default:
          break;
      }
    });
    this.root.addEventListener('click', (e) => {
      const t = e.target.closest('.dock-tab');
      if (t) this.setDockTab(t.dataset.tab);
    });
    this.root.addEventListener('mouseover', (e) => {
      if (e.target.closest('.menu-btn, .diff-card')) this.game.bus.emit('sfx', 'hover');
    });
  }

  renderDifficulty() {
    const wrap = this.$('.diff-cards');
    wrap.innerHTML = '';
    const prog = this.game.settings.progress;
    for (const d of Object.values(CONFIG.difficulties)) {
      const unlocked = this.game.settings.isUnlocked(d.id);
      const cleared = prog.cleared.includes(d.id);
      const best = prog.bestTimes[d.id];
      const card = el('button', `diff-card ${unlocked ? '' : 'locked'} diff-${d.id}`);
      card.innerHTML = `
        <div class="dc-name">${esc(d.name)}</div>
        <div class="dc-desc">${esc(d.desc)}</div>
        <div class="dc-meta">${d.timeLimit ? `限時 ${d.timeLimit / 60} 分鐘` : '無時間限制'}・${d.glitchInterval ? `每 ${d.glitchInterval} 秒故障` : '無故障'}</div>
        <div class="dc-status">${!unlocked ? `${icon('lock')}通關上一難度後解鎖` : cleared ? `${icon('check')}已通關${best ? `・最佳 ${fmtTime(best)}` : ''}` : '未通關'}</div>`;
      card.addEventListener('click', () => {
        if (!unlocked) {
          this.game.bus.emit('sfx', 'error');
          this.toast({ text: '請先通關上一個難度', kind: 'warn' });
          return;
        }
        this.startGame(d.id);
      });
      wrap.appendChild(card);
    }
  }

  startGame(diff) {
    this.closeAllModals();
    this.game.startGame(diff);
    this.show('hud');
    this.rebuildManipPanel();
    this.propPanel.rebuild();
    this.requestLock();
    this.renderPips();
    this.guideSeen = new Set();
    this.guideKey = null;
    this.setQuestOpen(false);
    if (!this.tutorial.done && diff === 'normal') this.tutorial.start();
    else this.tutorial.stop();
  }

  setQuestOpen(on) {
    this.questOpen = on;
    this.$('.quest-card').classList.toggle('open', on);
    this.$('.qc-toggle').textContent = on ? '收起步驟 ▲' : '點這裡看步驟 ▼';
  }

  /** 任務卡上的「需要哪種能力＋逐步說明」。 */
  renderGuide(guide) {
    const ab = this.$('.qc-ability');
    const goal = this.$('.qc-goal');
    const steps = this.$('.qc-steps');
    if (!guide) {
      ab.classList.add('hidden');
      goal.textContent = '';
      steps.innerHTML = '';
      return;
    }
    if (guide.mode) {
      const m = this.game.manip.modes.find((x) => x.id === guide.mode);
      const col = '#' + m.color.toString(16).padStart(6, '0');
      ab.innerHTML = `<span class="qa-ico" style="color:${col}">${icon('mode-' + guide.mode)}</span><span class="qa-text">需要能力：<b style="color:${col}">${esc(guide.ability)}</b></span><button class="qa-switch" data-act="guide-mode" data-mode="${guide.mode}">切換</button><span class="qa-ok">${icon('check')}已選用</span>`;
      ab.classList.remove('hidden');
    } else ab.classList.add('hidden');
    goal.textContent = guide.goal;
    steps.innerHTML = guide.steps.map((st) => `<li>${esc(stepText(st, this.touch))}</li>`).join('');
  }

  currentGuide() {
    const q = this.game.quest;
    const pp = this.game.player.position;
    if (q.state === 'return') return { key: 'tower', guide: TOWER_GUIDE, near: true };
    if (q.state !== 'collect') return { key: 'none', guide: null, near: false };
    const n = q.nextShard;
    if (!n) return { key: 'none', guide: null, near: false };
    return { key: 's' + n.id, guide: SHARD_GUIDES[n.id], near: n.entity.mesh.position.distanceTo(pp) < 34, shard: n };
  }

  resumeGame() {
    this.closeModal('pause');
    this.game.resume();
    if (!this.cursorMode) this.requestLock();
  }

  requestLock() {
    this.game.input.requestLock();
  }

  /** 開關操控面板。桌機：同時切換游標模式（解除指標鎖定）；觸控：只開關面板。 */
  setCursorMode(on, silent = false) {
    this.dockOpen = on;
    this.cursorMode = on && !this.touch;
    document.body.classList.toggle('cursor-mode', this.cursorMode);
    document.body.classList.toggle('dock-open', on);
    this.$('#dock').classList.toggle('hidden', !on);
    if (on) this.setDockTab(this.dockTab);
    if (this.cursorMode) {
      this.expectUnlock = true;
      this.game.input.exitLock();
      setTimeout(() => (this.expectUnlock = false), 300);
    } else if (!on && !silent && this.game.isPlaying()) this.requestLock();
    if (!silent) this.game.bus.emit('sfx', 'click');
  }

  setDockTab(tab) {
    this.dockTab = tab;
    for (const b of this.root.querySelectorAll('.dock-tab')) b.classList.toggle('active', b.dataset.tab === tab);
    this.$('#manip-panel').classList.toggle('inactive', tab !== 'manip');
    this.$('#prop-panel').classList.toggle('inactive', tab !== 'prop');
  }

  toggleFullscreen() {
    try {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else {
        const p = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
        if (p && p.then) p.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => this.toast({ text: '此瀏覽器不允許全螢幕', kind: 'warn' }));
        else if (!p) this.toast({ text: '此瀏覽器不支援全螢幕', kind: 'warn' });
      }
    } catch {
      this.toast({ text: '此瀏覽器不允許全螢幕', kind: 'warn' });
    }
  }

  openRuleEditor() {
    if (!this.game.isPlaying()) return;
    if (!this.cursorMode && !this.touch) this.setCursorMode(true);
    this.ruleEditor.renderBuilder();
    this.ruleEditor.renderRules();
    this.openModal('rule-editor');
  }

  closeRuleEditor() {
    this.closeModal('rule-editor');
  }

  // ---------- 事件 ----------
  bindEvents() {
    const g = this.game;
    g.bus.on('input:key', (code) => {
      if (g.state === 'playing') {
        if (code === 'Tab') {
          if (this.topModal() === 'rule-editor') this.closeRuleEditor();
          this.setCursorMode(!this.dockOpen);
        } else if (code === 'Escape') {
          if (this.topModal()) this.closeModal(this.topModal());
          else this.pauseGame();
        } else if (code === 'KeyL') {
          if (this.topModal() === 'rule-editor') this.closeRuleEditor();
          else this.openRuleEditor();
        } else if (code === 'KeyJ') {
          if (this.topModal() === 'quest-panel') this.closeModal('quest-panel');
          else {
            this.renderQuestPanel();
            this.openModal('quest-panel');
          }
        }
      } else if (g.state === 'paused' && code === 'Escape') {
        if (performance.now() - (this.pausedAt || 0) < 400) return; // 同一次 Esc 造成的解鎖＋按鍵
        if (this.topModal() && this.topModal() !== 'pause') this.closeModal(this.topModal());
        else this.resumeGame();
      } else if (code === 'Escape' && this.topModal()) this.closeModal(this.topModal());
    });
    g.bus.on('input:lock', ({ locked, was }) => {
      if (!locked && was && g.state === 'playing' && !this.cursorMode && !this.expectUnlock) this.pauseGame();
    });
    this.game.canvas.addEventListener('click', () => {
      if (g.state === 'playing' && !this.cursorMode && !this.touch && !g.input.locked) this.requestLock();
    });
    g.bus.on('toast', (t) => this.toast(t));
    g.bus.on('mode:changed', () => this.rebuildManipPanel());
    g.bus.on('world:built', () => {
      this.rebuildManipPanel();
      this.renderPips();
    });
    g.bus.on('panel:refresh', () => this.rebuildManipPanel());
    g.bus.on('selection:changed', (sel) => {
      if (this.dockOpen && sel.length && g.manip.mode.id === 'object') this.setDockTab('prop');
    });
    g.bus.on('panel:tick', () => {
      this.manipCtl?.refresh();
      this.propPanel.refresh();
    });
    for (const ev of ['zones:changed', 'portals:changed', 'fields:changed', 'region:changed', 'rules:changed']) g.bus.on(ev, () => this.manipCtl?.refresh());
    g.bus.on('tx:changed', (tx) => {
      this.$('.tx-bar').classList.toggle('hidden', !tx);
      if (tx) this.$('.tx-label').textContent = `預覽中：${tx.label}`;
    });
    this.$('.tx-ok').addEventListener('click', () => g.manip.tx.commit());
    this.$('.tx-cancel').addEventListener('click', () => g.manip.tx.cancel());
    g.bus.on('shard:collected', () => this.renderPips());
    g.bus.on('game:victory', (d) => this.showVictory(d));
    g.bus.on('game:defeat', (d) => {
      this.$('.defeat-text').textContent = `你收集了 ${d.shards} / 5 個現實碎片。世界在倒數結束前未能修復。`;
      this.show('defeat');
    });
    g.bus.on('glitch', () => {
      const o = this.$('.glitch-overlay');
      o.classList.remove('on');
      void o.offsetWidth;
      o.classList.add('on');
    });
    g.bus.on('settings:changed', ({ key, value }) => {
      if (key === 'showFps') this.$('.fps').classList.toggle('hidden', !value);
    });
    this.$('.fps').classList.toggle('hidden', !g.settings.get('showFps'));
  }

  pauseGame() {
    if (!this.game.isPlaying()) return;
    this.game.pause();
    this.pausedAt = performance.now();
    this.openModal('pause');
  }

  // ---------- HUD ----------
  buildHUD() {
    const tb = this.$('.toolbar');
    tb.innerHTML = '';
    this.game.manip.modes.forEach((m, i) => {
      const b = el('button', 'tool-slot');
      b.dataset.mode = m.id;
      b.title = `${i + 1} ${m.name}`;
      b.style.setProperty('--mc', '#' + m.color.toString(16).padStart(6, '0'));
      b.innerHTML = `<kbd>${i + 1}</kbd>${icon('mode-' + m.id)}<span class="tname">${esc(m.name)}</span>`;
      b.addEventListener('click', () => this.game.manip.setMode(m.id));
      tb.appendChild(b);
    });
  }

  renderPips() {
    const wrap = this.$('.qc-pips');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const s of this.game.quest.shards) {
      const p = el('span', `pip${s.collected ? ' on' : ''}`, icon('shard'));
      p.style.setProperty('--c', '#' + s.color.toString(16).padStart(6, '0'));
      p.title = s.name;
      wrap.appendChild(p);
    }
  }

  rebuildManipPanel() {
    const g = this.game;
    if (!g.manip) return;
    const mode = g.manip.mode;
    const tabs = this.$('.mode-tabs');
    tabs.innerHTML = '';
    g.manip.modes.forEach((m, i) => {
      const b = el('button', `mode-tab${m === mode ? ' active' : ''}`, icon('mode-' + m.id));
      b.title = `${i + 1} ${m.name}`;
      b.style.setProperty('--mc', '#' + m.color.toString(16).padStart(6, '0'));
      b.addEventListener('click', () => g.manip.setMode(m.id));
      tabs.appendChild(b);
    });
    this.$('#manip-panel .panel-title').innerHTML = `<span class="pt-ico" style="color:#${mode.color.toString(16).padStart(6, '0')}">${icon('mode-' + mode.id)}</span>${esc(mode.name)}操控`;
    this.manipCtl = renderControls(this.$('#manip-panel .panel-body'), mode.controls(), g.bus);
    // 工具列高亮
    this.$('.toolbar')
      .querySelectorAll('.tool-slot')
      .forEach((b) => b.classList.toggle('active', b.dataset.mode === mode.id));
    const def = MODE_ACTIONS[mode.id];
    const rows = [];
    if (def) {
      rows.push(`<div class="kh"><kbd>左鍵</kbd><span>${esc(def.primary)}</span></div>`);
      if (def.secondary) rows.push(`<div class="kh"><kbd>右鍵</kbd><span>${esc(def.secondary)}</span></div>`);
      for (const a of def.actions) if (!a.touchOnly) rows.push(`<div class="kh"><kbd>${esc(a.kbd)}</kbd><span>${esc(a.label)}${a.hold ? '（按住）' : ''}</span></div>`);
      if (mode.id === 'object') rows.push(`<div class="kh"><kbd>Shift</kbd><span>多選</span></div><div class="kh"><kbd>滾輪</kbd><span>抓取距離</span></div>`);
      if (mode.id === 'terrain') rows.push(`<div class="kh"><kbd>滾輪</kbd><span>筆刷大小</span></div>`);
    }
    this.$('.key-hints').innerHTML = `<div class="kh-title" style="color:var(--mode)">${icon('mode-' + mode.id)}${esc(mode.name)}</div>` + rows.join('');
    document.documentElement.style.setProperty('--mode', '#' + mode.color.toString(16).padStart(6, '0'));
  }

  toast({ text, kind = 'info' }) {
    const wrap = this.$('.toasts');
    const t = el('div', `toast ${kind}`, esc(text));
    wrap.appendChild(t);
    while (wrap.children.length > 4) wrap.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3700);
  }

  renderQuestPanel() {
    const g = this.game;
    const q = g.quest;
    this.$('.qp-sub').textContent = `難度：${g.difficulty.name}・已收集 ${q.collectedCount} / ${q.shards.length}・經過時間 ${fmtTime((performance.now() - g.stats.start) / 1000)}`;
    const list = this.$('.qp-list');
    list.innerHTML = '';
    for (const s of q.shards) {
      const row = el('div', `qp-item${s.collected ? ' done' : ''}`);
      row.style.setProperty('--c', '#' + s.color.toString(16).padStart(6, '0'));
      const d = s.collected ? '' : `${Math.round(s.entity.mesh.position.distanceTo(g.player.mesh.position))} m`;
      row.innerHTML = `<div class="qp-gem">${icon('shard')}</div><div class="qp-text"><b>${esc(s.name)}</b><small>${esc(s.area)}${d ? '・距離 ' + d : ''}</small>${s.collected ? '<p>已取得</p>' : this.guideHtml(SHARD_GUIDES[s.id])}</div><div class="qp-state">${s.collected ? icon('check') : '未取得'}</div>`;
      list.appendChild(row);
    }
    const tower = el('div', `qp-item tower${q.state === 'done' ? ' done' : ''}`);
    tower.innerHTML = `<div class="qp-gem">${icon('tower')}</div><div class="qp-text"><b>修復能源塔</b><small>世界中央</small><p>${q.state === 'collect' ? '收集全部 5 個碎片後，回到能源塔範圍內按 F。' : q.state === 'return' ? '碎片已齊！回到能源塔按 F 修復。' : '修復中／已完成'}</p></div><div class="qp-state">${q.state === 'done' ? icon('check') : ''}</div>`;
    list.appendChild(tower);
  }

  guideHtml(gd) {
    if (!gd) return '';
    const m = this.game.manip.modes.find((x) => x.id === gd.mode);
    const col = m ? '#' + m.color.toString(16).padStart(6, '0') : 'inherit';
    return `<p class="qp-ab"><span style="color:${col}">${icon('mode-' + gd.mode)}</span>需要能力：<b style="color:${col}">${esc(gd.ability)}</b>・${esc(gd.goal)}</p><ol class="qp-steps">${gd.steps.map((st) => `<li>${esc(stepText(st, this.touch))}</li>`).join('')}</ol>`;
  }

  showVictory(d) {
    this.show('victory');
    this.$('.rank').textContent = d.rank;
    this.$('.rank').className = `rank rank-${d.rank}`;
    const s = d.stats;
    this.$('.result-stats').innerHTML = [
      ['通關時間', fmtTime(d.seconds) + (d.isBest ? ' ★ 新紀錄' : '')],
      ['難度', d.difficulty.name],
      ['世界操控次數', s.manipulations],
      ['建立的規則', s.rulesCreated],
      ['最大能量連鎖', s.chainMax || 0],
      ['現實碎片', '5 / 5'],
    ]
      .map(([k, v]) => `<div class="rs"><small>${k}</small><b>${esc(v)}</b></div>`)
      .join('');
    const rewards = [];
    rewards.push(`<div class="reward"><b>獎勵：現實穩定核心</b><small>能源塔重新點亮，天空恢復平靜</small></div>`);
    if (d.unlocked) rewards.push(`<div class="reward new"><b>解鎖新世界：${esc(d.unlocked.name)}</b><small>${esc(d.unlocked.desc)}</small></div>`);
    if (!d.next) rewards.push(`<div class="reward new"><b>全部難度通關</b><small>你已征服混沌。</small></div>`);
    this.$('.rewards').innerHTML = rewards.join('');
    const acts = this.$('.result-actions');
    acts.innerHTML = '';
    if (d.next) {
      const b = el('button', 'btn primary', `進入更高難度：${esc(d.next.name)}`);
      b.addEventListener('click', () => this.startGame(d.next.id));
      acts.appendChild(b);
    }
    const again = el('button', 'btn', '再玩一次');
    again.addEventListener('click', () => this.startGame(d.difficulty.id));
    const menu = el('button', 'btn', '回到主選單');
    menu.dataset.act = 'menu';
    acts.append(again, menu);
  }

  buildSettings() {
    const s = this.game.settings;
    const schema = [
      { type: 'section', label: '畫面' },
      {
        type: 'select',
        label: '畫質',
        options: [
          { value: 'low', label: '低' },
          { value: 'medium', label: '中' },
          { value: 'high', label: '高' },
          { value: 'auto', label: '自動（建議）' },
        ],
        get: () => s.get('quality'),
        set: (v) => s.set('quality', v),
      },
      { type: 'slider', label: '視野 FOV', min: 55, max: 100, step: 1, unit: '°', get: () => s.get('fov'), set: (v) => s.set('fov', v) },
      { type: 'toggle', label: '顯示 FPS', get: () => s.get('showFps'), set: (v) => s.set('showFps', v) },
      { type: 'section', label: '音效' },
      { type: 'slider', label: '主音量', min: 0, max: 1, step: 0.05, get: () => s.get('masterVolume'), set: (v) => s.set('masterVolume', v) },
      { type: 'slider', label: '音效', min: 0, max: 1, step: 0.05, get: () => s.get('sfxVolume'), set: (v) => s.set('sfxVolume', v) },
      { type: 'slider', label: '環境音樂', min: 0, max: 1, step: 0.05, get: () => s.get('musicVolume'), set: (v) => s.set('musicVolume', v) },
      { type: 'section', label: '操作' },
      { type: 'slider', label: '滑鼠靈敏度', min: 0.2, max: 3, step: 0.05, unit: '×', get: () => s.get('sensitivity'), set: (v) => s.set('sensitivity', v) },
      { type: 'toggle', label: '反轉 Y 軸', get: () => s.get('invertY'), set: (v) => s.set('invertY', v) },
    ];
    this.settingsCtl = renderControls(this.$('.settings-body'), schema, this.game.bus);
  }

  // ---------- 每幀 ----------
  update(dt) {
    const g = this.game;
    if (g.state !== 'playing' && g.state !== 'paused') return;
    const p = g.player;
    // 能量
    const ep = (p.energy / CONFIG.player.maxEnergy) * 100;
    this.$('.chip-energy .bar i').style.width = `${ep}%`;
    this.$('.energy-val').textContent = Math.floor(p.energy);
    // 重力（相對鏡頭的方向）
    const gv = g.physics.gravityAt(new THREE.Vector3(p.position.x, p.position.y, p.position.z));
    this.$('.grav-val').textContent = `${dirName(gv)} ${gv.length().toFixed(0)}`;
    const local = gv.clone().applyQuaternion(g.camera.quaternion.clone().invert());
    const ang = Math.atan2(local.x, -local.y);
    this.$('.grav-ind i').style.transform = `rotate(${ang}rad)`;
    this.$('.grav-ind').classList.toggle('zero', gv.length() < 0.5);
    this.$('.time-val').textContent = `×${g.time.globalScale.toFixed(2)}${g.time.rewinding ? ' 倒流' : ''}`;
    this.$('.rules-val').textContent = `${g.rules.rules.filter((r) => r.enabled).length}`;
    // 任務
    const obj = g.quest.objective();
    this.setText('.qc-title', obj.title);
    this.setText('.qc-detail', obj.detail || '');
    const cg = this.currentGuide();
    if (cg.key !== this.guideKey) {
      this.guideKey = cg.key;
      this.renderGuide(cg.guide);
    }
    if (cg.guide?.mode) this.$('.qc-ability').classList.toggle('active', g.manip.mode.id === cg.guide.mode);
    if (cg.near && !this.guideSeen.has(cg.key) && !this.tutorial.active) {
      this.guideSeen.add(cg.key);
      this.setQuestOpen(true);
      if (cg.shard) this.toast({ text: `抵達試煉區「${cg.shard.area.split('・').pop()}」：需要「${cg.guide.ability}」能力，步驟寫在任務卡上`, kind: 'info' });
    }
    this.tutorial.update(dt);
    this.setText('.qc-diff', g.difficulty.name);
    const tl = g.glitch.diff.timeLimit;
    this.setText('.qc-timer', tl ? `穩定度 ${fmtTime(g.glitch.remaining)}` : fmtTime((performance.now() - g.stats.start) / 1000));
    this.$('.qc-timer').classList.toggle('danger', !!tl && g.glitch.remaining < 120);
    this.touchCtl.update();
    // 互動提示
    const prompt = this.$('.interact-prompt');
    const canActivate = g.quest.state === 'return' && g.quest.playerInTower();
    prompt.classList.toggle('hidden', !canActivate);
    if (canActivate && !prompt.dataset.set) {
      prompt.dataset.set = '1';
      prompt.innerHTML = `${icon('tower')}<span>${this.touch ? '點右側按鈕' : '按 <kbd>F</kbd>'} 嵌入 5 個現實碎片，修復能源塔</span>`;
    }
    // 準星目標
    const hv = g.manip.hover;
    const tl2 = this.$('.target-label');
    if (hv && (hv.entity?.flags.selectable || hv.receptor) && hv.distance < 80) {
      const e = hv.entity;
      let txt = hv.receptor ? `${hv.receptor.name}・${hv.receptor.charged ? '已充能' : Math.floor(hv.receptor.energy) + ' / ' + hv.receptor.capacity}` : e.name;
      if (e && e.isDynamic) txt += `・${Math.round(e.effectiveMass)} kg${e.props.energy > 0.5 ? `・能量 ${Math.round(e.props.energy)}` : ''}${e.frozen ? '・暫停中' : ''}`;
      tl2.textContent = txt;
      tl2.classList.add('show');
    } else tl2.classList.remove('show');
    this.$('.crosshair').classList.toggle('on-target', !!hv?.entity);
    this.$('.rewind-overlay').classList.toggle('on', g.time.rewinding);
    // 路標
    this.updateWaypoint(this.tutorial.target() || obj.target);
    this.$('.fps').textContent = `${Math.round(g.fps)} FPS・畫質 ${QUALITY_LEVELS[g.qualityLevel]?.name ?? ''}${g.autoActive ? '（自動）' : ''}・${g.objects.entities.length} 物體`;
    // 面板刷新（節流）
    this.slowTimer += dt;
    if (this.slowTimer > 0.25) {
      this.slowTimer = 0;
      if (this.dockOpen) {
        this.manipCtl?.refresh();
        this.propPanel.refresh();
      }
      this.rulesTick = (this.rulesTick || 0) + 1;
      if (this.topModal() === 'rule-editor' && this.rulesTick % 4 === 0) this.ruleEditor.refresh();
    }
  }

  setText(sel, t) {
    const n = this.$(sel);
    if (n && n.textContent !== t) n.textContent = t;
  }

  updateWaypoint(target) {
    const wp = this.$('.waypoint');
    if (!target) {
      wp.style.display = 'none';
      return;
    }
    wp.style.display = '';
    const cam = this.game.camera;
    const t = new THREE.Vector3(target.x, target.y + 1.5, target.z);
    const dist = t.distanceTo(cam.position);
    const v = t.clone().project(cam);
    const behind = t.clone().applyMatrix4(cam.matrixWorldInverse).z > 0;
    let x = v.x;
    let y = v.y;
    if (behind) {
      x = -x;
      y = -1;
    }
    const margin = 0.9;
    const off = behind || Math.abs(x) > margin || Math.abs(y) > margin;
    if (off) {
      const k = margin / Math.max(Math.abs(x), Math.abs(y), 1e-3);
      x *= k;
      y *= k;
    }
    // 視窗尺寸取自 renderer（避免每幀讀 window.innerWidth 觸發版面重算）
    const vw = this.game.camera.aspect * this.game.vh || window.innerWidth;
    const sx = ((x + 1) / 2) * vw;
    const sy = ((1 - y) / 2) * (this.game.vh || window.innerHeight);
    wp.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    if (off !== this.wpOff) {
      this.wpOff = off;
      wp.classList.toggle('edge', off);
    }
    this.setText('.wp-dist', `${Math.round(dist)} m`);
  }
}
