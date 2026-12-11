// Web Audio API 动态合成音效引擎：五声音阶连弹升调 + 元素专属质感 + 防爆音限流

const PENTATONIC_HZ = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.00, // A5
  1046.50, // C6
  1174.66, // D6
  1318.51, // E6
  1567.98, // G6
  1760.00, // A6
  2093.00, // C7
  2349.32, // D7
  2637.02, // E7
];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.lastHitTime = 0;
    this.lastElemTime = {};
    this.noiseBuffer = null;
  }

  setEnabled(flag) {
    this.enabled = !!flag;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 8;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.42;
      comp.connect(gain);
      gain.connect(this.ctx.destination);
      this.master = comp;

      // 预生成白噪缓冲供爆炸/雷电/碎冰使用
      const len = this.ctx.sampleRate * 0.4;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _ready() {
    if (!this.enabled) return false;
    if (!this.ctx || this.ctx.state !== 'running') return false;
    return true;
  }

  _canPlay(key, minGapMs) {
    const now = performance.now();
    if (now - (this.lastElemTime[key] || 0) < minGapMs) return false;
    this.lastElemTime[key] = now;
    return true;
  }

  playWallBounce(bounceIndex = 0) {
    if (!this._ready() || !this._canPlay('wall', 36)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const baseHz = 360 + Math.min(12, bounceIndex) * 42 + Math.random() * 35;
    osc.frequency.setValueAtTime(baseHz, t);
    osc.frequency.exponentialRampToValueAtTime(baseHz * 0.62, t + 0.055);
    g.gain.setValueAtTime(0.085, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  playHit(bounceIndex = 0, tier = 'normal') {
    if (!this._ready()) return;
    const now = performance.now();
    if (now - this.lastHitTime < 24) return; // 高密度弹幕限流保护
    this.lastHitTime = now;

    const t = this.ctx.currentTime;
    const idx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, bounceIndex));
    const freq = PENTATONIC_HZ[idx] * (0.985 + Math.random() * 0.03);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = tier === 'rainbow' ? 'sawtooth' : tier === 'crit' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * (tier === 'rainbow' ? 1.5 : 1.08), t + 0.08);

    const vol = tier === 'rainbow' ? 0.2 : tier === 'crit' ? 0.16 : 0.11;
    const dur = tier === 'rainbow' ? 0.19 : tier === 'crit' ? 0.13 : 0.085;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    if (tier === 'rainbow') {
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(4200, t);
      osc.connect(filt).connect(g).connect(this.master);
      // 炫彩高八度和弦叮声
      const osc2 = this.ctx.createOscillator();
      const g2 = this.ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, t);
      g2.gain.setValueAtTime(0.14, t);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc2.connect(g2).connect(this.master);
      osc2.start(t);
      osc2.stop(t + 0.23);
    } else {
      osc.connect(g).connect(this.master);
    }

    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  playElement(type) {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;

    if (type === 'lightning' && this._canPlay('lightning', 70)) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1400, t);
      osc.frequency.exponentialRampToValueAtTime(360, t + 0.09);
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.1);
    } else if ((type === 'bomb' || type === 'nuke') && this._canPlay('bomb', 90)) {
      // 低音重击 + 噪声冲击波
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(type === 'nuke' ? 150 : 120, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + (type === 'nuke' ? 0.28 : 0.18));
      g.gain.setValueAtTime(type === 'nuke' ? 0.34 : 0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (type === 'nuke' ? 0.3 : 0.2));
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.32);

      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(900, t);
        filt.frequency.exponentialRampToValueAtTime(160, t + 0.2);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.16, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        src.connect(filt).connect(ng).connect(this.master);
        src.start(t);
        src.stop(t + 0.21);
      }
    } else if (type === 'shatter' && this._canPlay('shatter', 80)) {
      // 清脆碎冰三连高音
      [2100, 2750, 3400].forEach((hz, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(hz, t + i * 0.02);
        g.gain.setValueAtTime(0.11, t + i * 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.02 + 0.09);
        osc.connect(g).connect(this.master);
        osc.start(t + i * 0.02);
        osc.stop(t + i * 0.02 + 0.1);
      });
    } else if (type === 'laser' && this._canPlay('laser', 85)) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1600, t);
      osc.frequency.exponentialRampToValueAtTime(420, t + 0.12);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.14);
    } else if (type === 'poison' && this._canPlay('poison', 100)) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(280, t);
      osc.frequency.exponentialRampToValueAtTime(620, t + 0.08);
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }

  playCatch() {
    if (!this._ready() || !this._canPlay('catch', 65)) return;
    const t = this.ctx.currentTime;
    [660, 990].forEach((hz, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t + i * 0.035);
      g.gain.setValueAtTime(0.11, t + i * 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.035 + 0.09);
      osc.connect(g).connect(this.master);
      osc.start(t + i * 0.035);
      osc.stop(t + i * 0.035 + 0.1);
    });
  }

  playGem() {
    if (!this._ready() || !this._canPlay('gem', 50)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180 + Math.random() * 260, t);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  playKill(isBig = false) {
    if (!this._ready() || !this._canPlay(isBig ? 'bigkill' : 'kill', isBig ? 40 : 55)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isBig ? 240 : 420, t);
    osc.frequency.exponentialRampToValueAtTime(isBig ? 60 : 120, t + (isBig ? 0.28 : 0.1));
    g.gain.setValueAtTime(isBig ? 0.28 : 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (isBig ? 0.3 : 0.11));
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + (isBig ? 0.32 : 0.12));
  }

  playHurt() {
    if (!this._ready() || !this._canPlay('hurt', 160)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(170, t);
    osc.frequency.linearRampToValueAtTime(75, t + 0.18);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  playLevelUp() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t + i * 0.065);
      g.gain.setValueAtTime(0.16, t + i * 0.065);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.065 + 0.24);
      osc.connect(g).connect(this.master);
      osc.start(t + i * 0.065);
      osc.stop(t + i * 0.065 + 0.26);
    });
  }

  playFusion() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    [440, 554.37, 659.25, 880, 1108.73, 1318.51].forEach((hz, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(hz, t + i * 0.055);
      g.gain.setValueAtTime(0.18, t + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.055 + 0.45);
      osc.connect(g).connect(this.master);
      osc.start(t + i * 0.055);
      osc.stop(t + i * 0.055 + 0.48);
    });
  }

  playBossWarning() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    [0, 0.22].forEach(offset => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, t + offset);
      osc.frequency.linearRampToValueAtTime(140, t + offset + 0.18);
      g.gain.setValueAtTime(0.18, t + offset);
      g.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.19);
      osc.connect(g).connect(this.master);
      osc.start(t + offset);
      osc.stop(t + offset + 0.2);
    });
  }

  playUiClick() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, t);
    osc.frequency.exponentialRampToValueAtTime(1020, t + 0.045);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.055);
  }
}
