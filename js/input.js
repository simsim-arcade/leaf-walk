// 키보드 · 마우스(끌어서 둘러보기 · 클릭 밟기, 커서는 마우스를 흔들면 나타남) · 터치(왼쪽 스틱 + 끌어서 둘러보기 + 톡 밟기)
export class Input {
  constructor(canvas, { isTouch, joystick, onStomp, onPauseChange }) {
    this.canvas = canvas; this.isTouch = isTouch; this.joystick = joystick;
    this.onStomp = onStomp; this.onPauseChange = onPauseChange;
    this.keys = new Set(); this.move = { x: 0, y: 0 };
    this.look = { dx: 0, dy: 0 };
    this.enabled = false; this.locked = false;
    this.looks = new Map(); this.joyId = null; this.joyCenter = null;

    addEventListener('keydown', e => {
      if (!this.enabled) return;
      this.keys.add(e.code);
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.onStomp(innerWidth / 2, innerHeight / 2); }
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    // 커서: 평소엔 숨기고, 마우스를 흔들면(짧은 시간에 많이 움직이면) 나타났다가 가만히 두면 다시 숨김
    this.shake = 0; this.cursorTimer = 0;
    addEventListener('mousemove', e => {
      if (isTouch || this.looks.size) return; // 끌어서 둘러보는 중에는 커서를 띄우지 않음
      this.shake = this.shake * 0.85 + Math.abs(e.movementX) + Math.abs(e.movementY);
      if (this.shake > 260 || !this.enabled) this.showCursor();
      else if (this.cursorVisible) this.showCursor(); // 보이는 동안 움직이면 계속 보이게
    });

    canvas.addEventListener('pointerdown', e => {
      if (!this.enabled) return;
      if (isTouch && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.45 && this.joyId === null) {
        const r = joystick.getBoundingClientRect();
        this.joyId = e.pointerId; this.joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        this.updateJoystick(e);
      } else this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 });
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!this.enabled) return;
      if (e.pointerId === this.joyId) { this.updateJoystick(e); return; }
      const l = this.looks.get(e.pointerId);
      if (!l) return;
      const dx = e.clientX - l.x, dy = e.clientY - l.y;
      l.x = e.clientX; l.y = e.clientY; l.moved += Math.abs(dx) + Math.abs(dy);
      const k = isTouch ? 0.005 : 0.0032;
      this.look.dx += dx * k; this.look.dy += dy * k;
      if (!isTouch && l.moved > 12) this.hideCursor();
    });
    const end = e => {
      if (e.pointerId === this.joyId) { this.joyId = null; this.move.x = this.move.y = 0; joystick.firstElementChild.style.transform = ''; return; }
      const l = this.looks.get(e.pointerId);
      if (l && l.moved < 12 && performance.now() - l.t < 260) this.onStomp(e.clientX, e.clientY);
      this.looks.delete(e.pointerId);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  showCursor() {
    this.cursorVisible = true;
    this.canvas.style.cursor = this.enabled ? 'crosshair' : 'default';
    clearTimeout(this.cursorTimer);
    this.cursorTimer = setTimeout(() => this.hideCursor(), 1800);
  }
  hideCursor() {
    if (!this.enabled) return;
    this.cursorVisible = false; this.shake = 0;
    this.canvas.style.cursor = 'none';
  }

  updateJoystick(e) {
    const dx = e.clientX - this.joyCenter.x, dy = e.clientY - this.joyCenter.y, max = 46;
    const d = Math.min(max, Math.hypot(dx, dy)), a = Math.atan2(dy, dx);
    this.joystick.firstElementChild.style.transform = `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px)`;
    this.move.x = Math.cos(a) * d / max; this.move.y = -Math.sin(a) * d / max;
  }

  // 이번 프레임 이동 입력 (-1~1)
  axes() {
    let x = this.move.x, y = this.move.y;
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y, len: Math.min(1, len), run: k.has('ShiftLeft') || k.has('ShiftRight') };
  }

  takeLook() { const l = { ...this.look }; this.look.dx = this.look.dy = 0; return l; }
}
