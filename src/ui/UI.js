import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { renderControls, el, esc } from './Controls.js';
import { PropertyPanel } from './PropertyPanel.js';
import { RuleEditor } from './RuleEditor.js';
import { dirName } from '../manip/modes/shared.js';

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
  <section><h3>目標</h3>
    <p>世界中央的能源塔正在崩壞。前往北、東、南、西、東南五個試煉區，運用操控能力取得 5 個現實碎片，再回到能源塔按 F 完成修復。每個試煉都有多種解法——自由組合你的能力。</p>
  </section>
</div>`;

// 所有畫面與 HUD。UI 只透過 game 的公開方法與事件溝通。
export class UI {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.cursorMode = false;
    this.expectUnlock = false;
    this.modal = null;
    this.toastTimer = 0;
    this.slowTimer = 0;
    game.ui = this;
    root.innerHTML = this.template();
    this.$ = (s) => root.querySelector(s);
    this.bindMenu();
    this.buildHUD();
    this.propPanel = new PropertyPanel(this.$('#prop-panel'), game);
    this.ruleEditor = new RuleEditor(this.$('#rule-editor'), game);
    this.buildSettings();
    this.bindEvents();
    this.show('menu');
    this.rebuildManipPanel();
  }

  template() {
    return `
    <div id="menu" class="screen menu">
      <div class="menu-inner">
        <div class="logo" data-text="REALITY ERROR">REALITY ERROR</div>
        <div class="logo-sub">失控現實</div>
        <p class="tagline">改寫物理、重塑地形、扭曲時空——在崩壞中修復世界。</p>
        <nav class="menu-nav">
          <button class="menu-btn primary" data-act="start"><span>開始遊戲</span><small>選擇世界難度</small></button>
          <button class="menu-btn" data-act="help"><span>操作說明</span><small>按鍵與操控模式</small></button>
          <button class="menu-btn" data-act="settings"><span>設定</span><small>畫質、音量、操作</small></button>
        </nav>
        <div class="menu-foot">v1.0 ・ 原創作品 ・ 建議使用滑鼠與鍵盤遊玩</div>
      </div>
    </div>
    <div id="difficulty" class="screen menu">
      <div class="menu-inner">
        <h1 class="screen-title">選擇世界</h1>
        <div class="diff-cards"></div>
        <div class="btn-row center"><button class="btn ghost" data-act="back">返回</button></div>
      </div>
    </div>
    <div id="hud" class="hidden">
      <div class="quest-tracker glass">
        <div class="qt-head"><span class="qt-label">任務</span><span class="qt-diff"></span><span class="qt-timer"></span></div>
        <div class="qt-title"></div>
        <div class="qt-pips"></div>
        <div class="qt-detail"></div>
        <div class="qt-hint"></div>
        <div class="qt-keys">J 詳細任務・Tab 操控面板</div>
      </div>
      <div class="status glass">
        <div class="stat-row"><span>能量</span><div class="bar energy"><i></i></div><b class="energy-val"></b></div>
        <div class="stat-row"><span>重力</span><div class="grav-ind"><i></i></div><b class="grav-val"></b></div>
        <div class="stat-row"><span>時間</span><b class="time-val"></b></div>
        <div class="stat-row rules-row"><span>規則</span><b class="rules-val"></b></div>
      </div>
      <div class="fps hidden"></div>
      <div class="crosshair"><i></i></div>
      <div class="target-label"></div>
      <div class="interact-prompt hidden"></div>
      <div class="waypoint"><div class="wp-icon"></div><div class="wp-dist"></div></div>
      <div class="toasts"></div>
      <div class="tx-bar hidden glass"><span class="tx-label"></span><button class="btn primary tx-ok">確認</button><button class="btn tx-cancel">取消</button></div>
      <div class="mode-hints"></div>
      <div class="toolbar glass"></div>
      <div class="cursor-hint">Tab 開啟操控面板</div>
      <div class="rewind-overlay"></div>
      <div class="glitch-overlay"></div>
    </div>
    <aside id="manip-panel" class="side-panel left glass hidden">
      <header><div class="panel-title">世界操控</div><div class="mode-tabs"></div></header>
      <div class="panel-body"></div>
    </aside>
    <aside id="prop-panel" class="side-panel right glass hidden">
      <header><div class="panel-title">物體屬性</div></header>
      <div class="panel-body"></div>
    </aside>
    <div id="rule-editor" class="modal hidden"></div>
    <div id="quest-panel" class="modal hidden">
      <div class="modal-card">
        <header class="modal-head"><div><h2>任務進度</h2><p class="qp-sub"></p></div><button class="icon-btn close" data-close>✕</button></header>
        <div class="qp-list"></div>
      </div>
    </div>
    <div id="pause" class="modal hidden">
      <div class="modal-card narrow pause-card">
        <h2>已暫停</h2>
        <nav class="menu-nav">
          <button class="menu-btn primary" data-act="resume"><span>繼續遊戲</span></button>
          <button class="menu-btn" data-act="help"><span>操作說明</span></button>
          <button class="menu-btn" data-act="settings"><span>設定</span></button>
          <button class="menu-btn" data-act="unstuck"><span>回到安全位置</span></button>
          <button class="menu-btn" data-act="restart"><span>重新開始</span></button>
          <button class="menu-btn" data-act="menu"><span>回到主選單</span></button>
        </nav>
      </div>
    </div>
    <div id="settings" class="modal hidden">
      <div class="modal-card">
        <header class="modal-head"><div><h2>設定</h2><p>設定會自動儲存</p></div><button class="icon-btn close" data-close>✕</button></header>
        <div class="settings-body"></div>
        <div class="btn-row"><button class="btn" data-act="reset-settings">恢復預設</button><button class="btn primary" data-close>完成</button></div>
      </div>
    </div>
    <div id="help" class="modal hidden">
      <div class="modal-card wide">
        <header class="modal-head"><div><h2>操作說明</h2><p>所有操控都會真實改變物理，而且可以互相組合。</p></div><button class="icon-btn close" data-close>✕</button></header>
        ${HELP_HTML}
      </div>
    </div>
    <div id="victory" class="screen result hidden">
      <div class="result-inner">
        <div class="result-kicker">能源塔修復完成</div>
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
        case 'reset-settings':
          this.game.settings.reset();
          this.buildSettings();
          break;
        default:
          break;
      }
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
        <div class="dc-status">${!unlocked ? '🔒 通關上一難度後解鎖' : cleared ? `✓ 已通關${best ? `・最佳 ${fmtTime(best)}` : ''}` : '未通關'}</div>`;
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
  }

  resumeGame() {
    this.closeModal('pause');
    this.game.resume();
    if (!this.cursorMode) this.requestLock();
  }

  requestLock() {
    this.game.input.requestLock();
  }

  setCursorMode(on, silent = false) {
    this.cursorMode = on;
    document.body.classList.toggle('cursor-mode', on);
    this.$('#manip-panel').classList.toggle('hidden', !on);
    this.$('#prop-panel').classList.toggle('hidden', !on);
    if (on) {
      this.expectUnlock = true;
      this.game.input.exitLock();
      setTimeout(() => (this.expectUnlock = false), 300);
    } else if (!silent && this.game.isPlaying()) this.requestLock();
    if (!silent) this.game.bus.emit('sfx', 'click');
  }

  openRuleEditor() {
    if (!this.game.isPlaying()) return;
    if (!this.cursorMode) this.setCursorMode(true);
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
          this.setCursorMode(!this.cursorMode);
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
      if (g.state === 'playing' && !this.cursorMode && !g.input.locked) this.requestLock();
    });
    g.bus.on('toast', (t) => this.toast(t));
    g.bus.on('mode:changed', () => this.rebuildManipPanel());
    g.bus.on('world:built', () => {
      this.rebuildManipPanel();
      this.renderPips();
    });
    g.bus.on('panel:refresh', () => this.rebuildManipPanel());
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
      b.style.setProperty('--mc', '#' + m.color.toString(16).padStart(6, '0'));
      b.innerHTML = `<kbd>${i + 1}</kbd><span class="glyph">${m.glyph}</span><span class="tname">${esc(m.name)}</span>`;
      b.addEventListener('click', () => this.game.manip.setMode(m.id));
      tb.appendChild(b);
    });
  }

  renderPips() {
    const wrap = this.$('.qt-pips');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const s of this.game.quest.shards) {
      const p = el('span', `pip${s.collected ? ' on' : ''}`);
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
      const b = el('button', `mode-tab${m === mode ? ' active' : ''}`, `<span>${m.glyph}</span>`);
      b.title = `${i + 1} ${m.name}`;
      b.style.setProperty('--mc', '#' + m.color.toString(16).padStart(6, '0'));
      b.addEventListener('click', () => g.manip.setMode(m.id));
      tabs.appendChild(b);
    });
    this.$('#manip-panel .panel-title').innerHTML = `<span style="color:#${mode.color.toString(16).padStart(6, '0')}">${mode.glyph}</span> ${esc(mode.name)}操控`;
    this.manipCtl = renderControls(this.$('#manip-panel .panel-body'), mode.controls(), g.bus);
    // 工具列高亮
    this.$('.toolbar')
      .querySelectorAll('.tool-slot')
      .forEach((b) => b.classList.toggle('active', b.dataset.mode === mode.id));
    this.$('.mode-hints').innerHTML = mode.hints.map((h) => `<span>${esc(h)}</span>`).join('');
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
      row.innerHTML = `<div class="qp-gem"></div><div class="qp-text"><b>${esc(s.name)}</b><small>${esc(s.area)}${d ? '・距離 ' + d : ''}</small><p>${s.collected ? '已取得' : esc(s.hint)}</p></div><div class="qp-state">${s.collected ? '✓' : '未取得'}</div>`;
      list.appendChild(row);
    }
    const tower = el('div', `qp-item tower${q.state === 'done' ? ' done' : ''}`);
    tower.innerHTML = `<div class="qp-gem"></div><div class="qp-text"><b>修復能源塔</b><small>世界中央</small><p>${q.state === 'collect' ? '收集全部 5 個碎片後，回到能源塔範圍內按 F。' : q.state === 'return' ? '碎片已齊！回到能源塔按 F 修復。' : '修復中／已完成'}</p></div><div class="qp-state">${q.state === 'done' ? '✓' : '—'}</div>`;
    list.appendChild(tower);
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
          { value: 'low', label: '低（最佳效能）' },
          { value: 'medium', label: '中' },
          { value: 'high', label: '高（光暈＋高解析陰影）' },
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
    this.$('.bar.energy i').style.width = `${ep}%`;
    this.$('.energy-val').textContent = Math.floor(p.energy);
    // 重力（相對鏡頭的方向）
    const gv = g.physics.gravityAt(new THREE.Vector3(p.position.x, p.position.y, p.position.z));
    this.$('.grav-val').textContent = `${dirName(gv)} ${gv.length().toFixed(0)}`;
    const local = gv.clone().applyQuaternion(g.camera.quaternion.clone().invert());
    const ang = Math.atan2(local.x, -local.y);
    this.$('.grav-ind i').style.transform = `rotate(${ang}rad)`;
    this.$('.grav-ind').classList.toggle('zero', gv.length() < 0.5);
    this.$('.time-val').textContent = `世界 ×${g.time.globalScale.toFixed(2)}${g.time.rewinding ? '・倒流中' : ''}`;
    this.$('.rules-val').textContent = `${g.rules.rules.filter((r) => r.enabled).length} 條生效`;
    // 任務
    const obj = g.quest.objective();
    this.$('.qt-title').textContent = obj.title;
    this.$('.qt-detail').textContent = obj.detail || '';
    this.$('.qt-hint').textContent = obj.hint || '';
    this.$('.qt-diff').textContent = g.difficulty.name;
    const tl = g.glitch.diff.timeLimit;
    this.$('.qt-timer').textContent = tl ? `穩定度 ${fmtTime(g.glitch.remaining)}` : fmtTime((performance.now() - g.stats.start) / 1000);
    this.$('.qt-timer').classList.toggle('danger', !!tl && g.glitch.remaining < 120);
    // 互動提示
    const prompt = this.$('.interact-prompt');
    const canActivate = g.quest.state === 'return' && g.quest.playerInTower();
    prompt.classList.toggle('hidden', !canActivate);
    if (canActivate) prompt.innerHTML = '<kbd>F</kbd> 嵌入 5 個現實碎片，修復能源塔';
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
    this.updateWaypoint(obj.target);
    this.$('.fps').textContent = `${Math.round(g.fps)} FPS・${g.objects.entities.length} 物體`;
    // 面板刷新（節流）
    this.slowTimer += dt;
    if (this.slowTimer > 0.25) {
      this.slowTimer = 0;
      if (this.cursorMode) {
        this.manipCtl?.refresh();
        this.propPanel.refresh();
      }
      this.rulesTick = (this.rulesTick || 0) + 1;
      if (this.topModal() === 'rule-editor' && this.rulesTick % 4 === 0) this.ruleEditor.refresh();
    }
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
    const sx = ((x + 1) / 2) * window.innerWidth;
    const sy = ((1 - y) / 2) * window.innerHeight;
    wp.style.transform = `translate(${sx}px, ${sy}px)`;
    wp.classList.toggle('edge', off);
    this.$('.wp-dist').textContent = `${Math.round(dist)} m`;
  }
}
