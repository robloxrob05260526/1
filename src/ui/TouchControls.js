import { icon } from './icons.js';
import { MODE_ACTIONS } from './modeActions.js';

// 觸控操作：左半邊虛擬搖桿、右半邊拖曳轉視角（輕點＝主要動作），
// 右下角跳躍／主要／次要按鈕，以及依目前操控模式變化的動作按鈕。
export class TouchControls {
  constructor(root, game, ui) {
    this.root = root;
    this.game = game;
    this.ui = ui;
    this.input = game.input;
    this.multi = false;
    this.stick = null; // { id, ox, oy }
    this.look = null; // { id, x, y, t, sx, sy, moved }
    root.innerHTML = `
      <div class="t-zone t-left"></div>
      <div class="t-zone t-right"></div>
      <div class="t-stick hidden"><div class="t-knob"></div></div>
      <div class="t-cluster">
        <div class="t-ctx"></div>
        <div class="t-main">
          <button class="t-btn t-sec" data-btn="2"><span class="t-ico"></span><small></small></button>
          <button class="t-btn t-pri" data-btn="0"><span class="t-ico">${icon('primary')}</span><small></small></button>
          <button class="t-btn t-jump" data-key="Space">${icon('jump')}<small>跳躍</small></button>
          <button class="t-btn t-down hidden" data-key="KeyC">${icon('down')}<small>下降</small></button>
        </div>
      </div>
      <button class="t-btn t-interact hidden" data-key="KeyF">${icon('interact')}<small>修復能源塔</small></button>`;
    this.$ = (s) => root.querySelector(s);
    this.bindZones();
    this.bindButtons(root);
    game.bus.on('mode:changed', () => this.rebuild());
    this.rebuild();
  }

  rebuild() {
    const mode = this.game.manip.mode;
    const def = MODE_ACTIONS[mode.id] || { actions: [] };
    this.$('.t-pri small').textContent = def.primary || '使用';
    const sec = this.$('.t-sec');
    sec.classList.toggle('hidden', !def.secondary);
    sec.querySelector('small').textContent = def.secondary || '';
    sec.querySelector('.t-ico').innerHTML = icon('secondary');
    const ctx = this.$('.t-ctx');
    ctx.innerHTML = '';
    const list = [...def.actions];
    if (def.multi) list.unshift({ toggle: 'multi', label: '多選', icon: 'check' });
    for (const a of list) {
      const b = document.createElement('button');
      b.className = 't-btn t-small';
      if (a.key) b.dataset.key = a.key;
      if (a.hold) b.dataset.hold = '1';
      if (a.wheel) b.dataset.wheel = String(a.wheel);
      if (a.toggle) {
        b.dataset.toggle = a.toggle;
        b.classList.toggle('on', this[a.toggle]);
      }
      b.innerHTML = `${icon(a.icon)}<small>${a.short || a.label}</small>`;
      ctx.appendChild(b);
    }
    this.bindButtons(ctx);
  }

  bindButtons(scope) {
    for (const b of scope.querySelectorAll('.t-btn')) {
      if (b._bound) continue;
      b._bound = true;
      const down = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.game.audio.ensure();
        b.classList.add('pressed');
        if (b.dataset.toggle) {
          this[b.dataset.toggle] = !this[b.dataset.toggle];
          b.classList.toggle('on', this[b.dataset.toggle]);
          return;
        }
        if (b.dataset.key) this.input.pressKey(b.dataset.key);
        if (b.dataset.btn) this.input.virtualDown(Number(b.dataset.btn), this.multi);
        if (b.dataset.wheel) {
          const n = Number(b.dataset.wheel);
          this.input.addWheel(n);
          clearInterval(b._rep);
          b._rep = setInterval(() => this.input.addWheel(n), 120);
        }
      };
      const up = (e) => {
        e.preventDefault();
        b.classList.remove('pressed');
        clearInterval(b._rep);
        if (b.dataset.key) this.input.releaseKey(b.dataset.key);
        if (b.dataset.btn) this.input.virtualUp(Number(b.dataset.btn));
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', (e) => b.classList.contains('pressed') && up(e));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  bindZones() {
    const left = this.$('.t-left');
    const right = this.$('.t-right');
    const stick = this.$('.t-stick');
    const knob = this.$('.t-knob');
    const R = 52;
    left.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.game.audio.ensure();
      left.setPointerCapture?.(e.pointerId);
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
      stick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      knob.style.transform = '';
      stick.classList.remove('hidden');
    });
    left.addEventListener('pointermove', (e) => {
      const s = this.stick;
      if (!s || s.id !== e.pointerId) return;
      let dx = e.clientX - s.ox;
      let dy = e.clientY - s.oy;
      const d = Math.hypot(dx, dy);
      if (d > R) {
        dx = (dx / d) * R;
        dy = (dy / d) * R;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const m = Math.min(1, d / R);
      const k = m < 0.12 ? 0 : (m - 0.12) / 0.88;
      this.input.setMove(d > 0 ? (dx / Math.max(d, 1e-3)) * k : 0, d > 0 ? (-dy / Math.max(d, 1e-3)) * k : 0);
    });
    const endStick = (e) => {
      if (!this.stick || this.stick.id !== e.pointerId) return;
      this.stick = null;
      this.input.setMove(0, 0);
      stick.classList.add('hidden');
    };
    left.addEventListener('pointerup', endStick);
    left.addEventListener('pointercancel', endStick);

    right.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.game.audio.ensure();
      right.setPointerCapture?.(e.pointerId);
      this.look = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: false };
    });
    right.addEventListener('pointermove', (e) => {
      const l = this.look;
      if (!l || l.id !== e.pointerId) return;
      const k = 1.6; // 觸控視角靈敏度（再乘上設定中的靈敏度）
      this.input.addLook((e.clientX - l.x) * k, (e.clientY - l.y) * k);
      l.x = e.clientX;
      l.y = e.clientY;
      if (Math.hypot(e.clientX - l.sx, e.clientY - l.sy) > 12) l.moved = true;
    });
    const endLook = (e) => {
      const l = this.look;
      if (!l || l.id !== e.pointerId) return;
      this.look = null;
      // 輕點畫面＝對準星位置執行主要動作
      if (!l.moved && performance.now() - l.t < 260 && e.type === 'pointerup') {
        this.input.virtualDown(0, this.multi);
        this.input.virtualUp(0);
      }
    };
    right.addEventListener('pointerup', endLook);
    right.addEventListener('pointercancel', endLook);
  }

  /** 每幀更新：情境按鈕（無重力下降、修復能源塔）。 */
  update() {
    const g = this.game;
    this.$('.t-down').classList.toggle('hidden', !g.player.zeroG);
    const canActivate = g.quest.state === 'return' && g.quest.playerInTower();
    this.$('.t-interact').classList.toggle('hidden', !canActivate);
  }

  reset() {
    this.stick = null;
    this.look = null;
    this.input.setMove(0, 0);
    this.$('.t-stick').classList.add('hidden');
    for (const k of ['Space', 'KeyC', 'KeyR', 'KeyV', 'KeyB', 'KeyZ']) this.input.releaseKey(k);
  }
}
