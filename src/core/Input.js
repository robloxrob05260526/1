// 鍵盤／滑鼠輸入。支援指標鎖定（第一人稱瞄準）與游標模式（面板操作）。
export class Input {
  constructor(canvas, bus) {
    this.canvas = canvas;
    this.bus = bus;
    this.keys = new Set();
    this.pressed = new Set(); // 本幀按下
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.buttons = new Set();
    this.mouseX = 0;
    this.mouseY = 0;
    this.locked = false;
    this.enabled = false; // 遊戲進行中才接受遊戲輸入
    this.dragOrbit = false;
    this._downPos = null;
    // 觸控：虛擬搖桿向量（-1~1）與是否為觸控裝置
    this.touch = false;
    this.moveX = 0;
    this.moveY = 0;

    window.addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      if (e.code === 'Tab') e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      this.bus.emit('input:key', e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.buttons.clear();
    });

    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this._downPos = { x: e.clientX, y: e.clientY, button: e.button, t: performance.now() };
      this.buttons.add(e.button);
      if (this.locked) this.bus.emit('input:down', { button: e.button, shift: e.shiftKey, cursor: false });
      else if (e.button === 0) this.bus.emit('input:down', { button: 0, shift: e.shiftKey, cursor: true });
    });
    window.addEventListener('mouseup', (e) => {
      this.buttons.delete(e.button);
      if (!this.enabled) return;
      const d = this._downPos;
      if (!this.locked && d && d.button === 2 && !this.dragOrbit) {
        this.bus.emit('input:down', { button: 2, shift: e.shiftKey, cursor: true });
        this.bus.emit('input:up', { button: 2, cursor: true });
      } else {
        this.bus.emit('input:up', { button: e.button, cursor: !this.locked });
      }
      this.dragOrbit = false;
      this._downPos = null;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (this.locked) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      } else if (this.buttons.has(2) && this._downPos) {
        const moved = Math.hypot(e.clientX - this._downPos.x, e.clientY - this._downPos.y);
        if (moved > 5) this.dragOrbit = true;
        if (this.dragOrbit) {
          this.mouseDX += e.movementX;
          this.mouseDY += e.movementY;
        }
      }
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this.wheel += Math.sign(e.deltaY);
      },
      { passive: false }
    );
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      this.bus.emit('input:lock', { locked: this.locked, was });
    });
  }

  // ---------- 觸控用的虛擬輸入 ----------
  setMove(x, y) {
    this.moveX = x;
    this.moveY = y;
  }
  addLook(dx, dy) {
    this.mouseDX += dx;
    this.mouseDY += dy;
  }
  pressKey(code) {
    if (!this.keys.has(code)) this.pressed.add(code);
    this.keys.add(code);
    this.bus.emit('input:key', code);
  }
  releaseKey(code) {
    this.keys.delete(code);
  }
  virtualDown(button, shift = false) {
    if (!this.enabled) return;
    this.buttons.add(button);
    this.bus.emit('input:down', { button, shift, cursor: false });
  }
  virtualUp(button) {
    this.buttons.delete(button);
    if (!this.enabled) return;
    this.bus.emit('input:up', { button, cursor: false });
  }
  addWheel(n) {
    this.wheel += n;
  }

  requestLock() {
    if (this.touch) return;
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && p.catch) p.catch(() => {});
    } catch {
      /* 部分瀏覽器不支援，退回游標模式 */
    }
  }
  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }
  down(code) {
    return this.enabled && this.keys.has(code);
  }
  justPressed(code) {
    return this.enabled && this.pressed.has(code);
  }
  consumeMouse() {
    const d = { x: this.mouseDX, y: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }
  consumeWheel() {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }
  endFrame() {
    this.pressed.clear();
  }
}

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') && t.type !== 'range' && t.type !== 'checkbox';
}
