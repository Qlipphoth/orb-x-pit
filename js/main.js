import { WORLD } from './config.js';
import { SaveStore } from './storage.js';
import { SoundEngine } from './audio.js';
import { HapticsEngine } from './haptics.js';
import { GameEngine } from './engine.js';
import { GameRenderer } from './renderer.js';
import { GameUI } from './ui.js';

const canvas = document.getElementById('game-canvas');
const store = new SaveStore();
const sound = new SoundEngine();
const haptics = new HapticsEngine();
const renderer = new GameRenderer(canvas);

let engine;
let ui;

engine = new GameEngine({
  store,
  sound,
  haptics,
  callbacks: {
    onHudUpdate: (snap) => ui.updateHud(snap),
    onLevelUp: (choices, rerollsLeft) => ui.showLevelUpModal(choices, rerollsLeft),
    onFusion: (pairs) => ui.showFusionModal(pairs),
    onBossVictory: (summary) => ui.showBossVictoryModal(summary),
    onGameOver: (summary) => ui.showGameOverModal(summary),
  },
});

ui = new GameUI({
  store,
  sound,
  haptics,
  actions: {
    startRun: (heroId, difficultyId) => {
      ui.hideAllModals();
      ui.showScreen('battle');
      engine.startRun(heroId, difficultyId || store.data.selectedDifficulty);
    },
    pickUpgrade: (choice) => engine.applyUpgradeChoice(choice),
    rerollChoices: () => engine.rerollChoices(),
    executeFusion: (pair) => engine.executeFusion(pair),
    claimFusionFallback: () => engine.claimFusionFallbackReward(),
    togglePause: () => {
      if (engine.state === 'playing') {
        engine.state = 'paused';
        ui.showPauseModal(engine.orbs, engine.passives);
      } else if (engine.state === 'paused') {
        ui.hideAllModals();
        engine.state = 'playing';
      }
    },
    resume: () => {
      ui.hideAllModals();
      if (engine.state === 'paused') engine.state = 'playing';
    },
    abortRun: () => {
      engine.finishRun(false);
    },
    enterEndless: () => engine.enterEndlessMode(),
    cashOutVictory: () => engine.finishRun(true),
  },
});

// ==================== 单手全屏拖拽操控（触屏 + 鼠标统一支持） ====================
let activePointerId = null;
let lastClientX = 0;
let lastClientY = 0;

function clientDeltaToWorld(dxPx, dyPx) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return [0, 0];
  return [
    (dxPx / rect.width) * WORLD.W,
    (dyPx / rect.height) * WORLD.H,
  ];
}

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (engine.state !== 'playing') return;
  activePointerId = e.pointerId;
  lastClientX = e.clientX;
  lastClientY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (activePointerId !== e.pointerId || engine.state !== 'playing') return;
  const dxPx = e.clientX - lastClientX;
  const dyPx = e.clientY - lastClientY;
  lastClientX = e.clientX;
  lastClientY = e.clientY;
  const [wdx, wdy] = clientDeltaToWorld(dxPx, dyPx);
  // 轻微加速系数 (1.18)，单手拇指小幅滑动就能覆盖全场走位！
  engine.movePlayerBy(wdx * 1.18, wdy * 1.18);
});

const releasePointer = (e) => {
  if (activePointerId === e.pointerId) {
    activePointerId = null;
  }
};
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);

// 桌面键盘附加支持（WASD / 方向键 / ESC暂停）
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') engine.keys.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') engine.keys.right = true;
  if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') engine.keys.up = true;
  if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') engine.keys.down = true;
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
    if (engine.state === 'playing' || engine.state === 'paused') {
      if (engine.state === 'playing') {
        engine.state = 'paused';
        ui.showPauseModal(engine.orbs, engine.passives);
      } else {
        ui.hideAllModals();
        engine.state = 'playing';
      }
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') engine.keys.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') engine.keys.right = false;
  if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') engine.keys.up = false;
  if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') engine.keys.down = false;
});

window.addEventListener('resize', () => {
  renderer.resize();
  if (!document.getElementById('screen-skills').classList.contains('hidden')) {
    ui.drawSkillTreeLines();
  }
});

// ==================== 60FPS 主渲染循环 ====================
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  engine.update(dt);
  renderer.render(engine, now);
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
