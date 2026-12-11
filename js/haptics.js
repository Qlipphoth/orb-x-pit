// 触觉振动反馈模块（支持手机端 navigator.vibrate 分层轻/中/重震动，带限流防止过热）

export class HapticsEngine {
  constructor() {
    this.enabled = true;
    this.lastTime = 0;
  }

  setEnabled(flag) {
    this.enabled = !!flag;
  }

  _vibrate(pattern, minGapMs = 60) {
    if (!this.enabled) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    const now = performance.now();
    if (now - this.lastTime < minGapMs) return;
    this.lastTime = now;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Some browsers restrict vibrate before user gesture
    }
  }

  tick() {
    this._vibrate(8, 70);
  }

  crit() {
    this._vibrate(16, 80);
  }

  rainbow() {
    this._vibrate([18, 24, 28], 120);
  }

  hurt() {
    this._vibrate([45, 30, 45], 180);
  }

  fusion() {
    this._vibrate([25, 35, 35, 35, 60], 250);
  }

  bossKill() {
    this._vibrate([50, 40, 70, 40, 110], 300);
  }
}
