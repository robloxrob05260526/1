import { icon } from './icons.js';
import { esc } from './Controls.js';

// 新手教學：第一次進入遊戲時，以畫面上方的提示卡一步步帶玩家操作。
// 每一步都偵測玩家真的做到了才前進（資訊步驟則按「下一步」）。卡片不會擋住遊戲畫面中央。
export class Tutorial {
  constructor(root, game, ui) {
    this.game = game;
    this.ui = ui;
    this.active = false;
    this.i = 0;
    this.el = document.createElement('div');
    this.el.className = 'coach hidden';
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-coach]');
      if (!b) return;
      e.stopPropagation();
      this.game.bus.emit('sfx', 'click');
      if (b.dataset.coach === 'next') this.next();
      else if (b.dataset.coach === 'skip') this.finish(true);
    });
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    game.bus.on('sfx', (n) => n === 'jump' && (this.jumped = true));
    game.bus.on('game:menu', () => this.stop());
    game.bus.on('game:victory', () => this.stop());
    game.bus.on('game:defeat', () => this.stop());
  }

  get done() {
    return !!this.game.settings.progress.tutorialDone;
  }

  steps() {
    const touch = this.ui.touch;
    const g = this.game;
    const tool = () => g.manip;
    return [
      {
        title: '移動',
        text: touch ? '用<b>左半邊</b>螢幕當搖桿，按住往想去的方向拖曳。推到底會奔跑。' : '用 <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移動，按住 <kbd>Shift</kbd> 奔跑。',
        hl: touch ? '.t-left' : null,
        enter: (s) => (s.start = g.player.position.clone()),
        check: (s) => g.player.position.distanceTo(s.start) > 3,
      },
      {
        title: '轉動視角',
        text: touch ? '在<b>右半邊</b>螢幕拖曳，轉動鏡頭看看四周。' : '點一下畫面鎖定滑鼠，移動滑鼠轉動鏡頭。',
        hl: touch ? '.t-right' : null,
        enter: (s) => ((s.yaw = g.camRig.yaw), (s.turn = 0)),
        check: (s) => {
          s.turn += Math.abs(g.camRig.yaw - s.yaw);
          s.yaw = g.camRig.yaw;
          return s.turn > 0.9;
        },
      },
      {
        title: '跳躍',
        text: touch ? '點右下角的<b>跳躍</b>按鈕。' : '按 <kbd>空白鍵</kbd> 跳躍。',
        hl: touch ? '.t-jump' : null,
        enter: () => (this.jumped = false),
        check: () => this.jumped,
      },
      {
        title: '你的目標',
        text: `世界正在崩壞。找到 <b>5 個現實碎片</b>，帶回世界中央的<b>能源塔</b>修復它。<br>畫面上的<b>菱形路標</b>會一直指向下一個目標，左上角的<b>任務卡</b>會告訴你該怎麼做。`,
        hl: '.quest-card',
        info: true,
      },
      {
        title: '選取物體',
        text: touch
          ? '工具列選<b>「物體」</b>，走到路標指的<b>藍色方塊</b>旁，準星對準它後點<b>「選取」</b>（或輕點右半邊）。'
          : '先按 <kbd>1</kbd> 切到<b>「物體」</b>模式，走到路標指的<b>藍色方塊</b>旁，準星對準它按<b>滑鼠左鍵</b>。',
        hl: touch ? '.tool-slot[data-mode=object], .t-pri' : '.tool-slot[data-mode=object]',
        target: () => this.nearestBlueBox(),
        check: () => tool().selection.length > 0,
      },
      {
        title: '抓取與放下',
        text: touch ? '點<b>「抓取」</b>把它舉起來，走幾步，再點一次「抓取」放下。' : '按 <kbd>E</kbd> 把它舉起來，走幾步，再按一次 <kbd>E</kbd> 放下。',
        hl: touch ? '.t-ctx [data-key=KeyE]' : null,
        enter: (s) => (s.held = false),
        check: (s) => {
          if (tool().held.length) s.held = true;
          return s.held && !tool().held.length;
        },
      },
      {
        title: '7 種改寫現實的能力',
        text: `下方工具列有<b>物體、重力、地形、時間、空間、能量、規則</b> 7 種能力。<br>每個碎片要用不同能力：靠近時，<b>任務卡會寫出需要哪種能力和每一步怎麼做</b>，還有一鍵切換按鈕。`,
        hl: '.toolbar',
        info: true,
        last: true,
      },
    ];
  }

  nearestBlueBox() {
    const p = this.game.player.position;
    let best = null;
    let bd = Infinity;
    for (const e of this.game.objects.entities) {
      if (e.removed || e.name !== '藍色方塊') continue;
      const d = e.mesh.position.distanceTo(p);
      if (d < bd) ((bd = d), (best = e));
    }
    return best ? best.mesh.position : null;
  }

  start() {
    this.list = this.steps();
    this.active = true;
    this.i = 0;
    this.el.classList.remove('hidden');
    document.body.classList.add('coaching');
    this.enter();
  }

  stop() {
    this.active = false;
    this.el.classList.add('hidden');
    document.body.classList.remove('coaching');
    this.highlight(null);
  }

  finish(skipped) {
    this.stop();
    this.game.settings.progress.tutorialDone = true;
    this.game.settings.saveProgress();
    this.game.bus.emit('toast', { text: skipped ? '已略過教學：之後可在暫停選單重新播放' : '教學完成！跟著路標去找第一個碎片吧', kind: 'good' });
  }

  enter() {
    const s = this.list[this.i];
    s.state = {};
    s.enter?.(s.state);
    s.doneAt = 0;
    const n = this.list.length;
    this.el.innerHTML = `
      <div class="coach-head"><span class="coach-tag">${icon('help')}新手教學</span><span class="coach-n">${this.i + 1} / ${n}</span>
        <button class="coach-skip" data-coach="skip">略過</button></div>
      <div class="coach-title">${esc(s.title)}</div>
      <div class="coach-text">${s.text}</div>
      <div class="coach-foot">
        <div class="coach-dots">${this.list.map((_, k) => `<i class="${k < this.i ? 'on' : k === this.i ? 'cur' : ''}"></i>`).join('')}</div>
        ${s.info ? `<button class="coach-next" data-coach="next">${s.last ? '開始冒險' : '下一步'}</button>` : '<span class="coach-wait">完成後自動進入下一步</span>'}
      </div>`;
    this.el.classList.remove('ok');
    this.highlight(s.hl);
  }

  next() {
    if (!this.active) return;
    if (this.i >= this.list.length - 1) return this.finish(false);
    this.i++;
    this.enter();
  }

  highlight(sel) {
    for (const n of document.querySelectorAll('.coach-hl')) n.classList.remove('coach-hl');
    if (!sel) return;
    for (const n of document.querySelectorAll(sel)) n.classList.add('coach-hl');
  }

  /** 教學步驟可以覆寫路標目標。 */
  target() {
    if (!this.active) return null;
    return this.list[this.i].target?.() || null;
  }

  update(dt) {
    if (!this.active || !this.game.isPlaying()) return;
    const s = this.list[this.i];
    if (s.info) return;
    if (s.doneAt) {
      s.doneAt += dt;
      if (s.doneAt > 0.7) this.next();
      return;
    }
    if (s.check(s.state)) {
      s.doneAt = 1e-3;
      this.el.classList.add('ok');
      this.game.bus.emit('sfx', 'confirm');
    }
  }
}
