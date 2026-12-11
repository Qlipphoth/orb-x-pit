import { WORLD } from './config.js';

const DAMAGE_COLORS = {
  normal: '#f4f8ff',
  fire: '#ff7b29',
  lightning: '#38f3ff',
  frost: '#7de8ff',
  poison: '#52ff5b',
  blood: '#ff3568',
  split: '#ff66e8',
  laser: '#d58cff',
  bomb: '#ffc947',
  crit: '#ffe347',
  heal: '#4eff8a',
  info: '#7ce8ff',
};

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.scale = 1;
    this.stars = Array.from({ length: 42 }, () => ({
      x: Math.random() * WORLD.W,
      y: Math.random() * WORLD.H,
      r: 0.8 + Math.random() * 1.8,
      spd: 14 + Math.random() * 28,
      alpha: 0.15 + Math.random() * 0.4,
    }));
    this.resize();
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(rect.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * this.dpr));
    this.scaleX = this.canvas.width / WORLD.W;
    this.scaleY = this.canvas.height / WORLD.H;
  }

  render(engine, nowMs) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.scaleX, this.scaleY);

    // 屏幕震动偏移
    if (engine.shake > 0.1) {
      const sx = (Math.random() - 0.5) * engine.shake * 1.7;
      const sy = (Math.random() - 0.5) * engine.shake * 1.7;
      ctx.translate(sx, sy);
    }

    this.drawBackdrop(ctx, engine, nowMs);
    this.drawWallFlashes(ctx, engine);
    this.drawDangerLine(ctx, engine, nowMs);
    this.drawLaserBeams(ctx, engine);
    this.drawShockwaves(ctx, engine);
    this.drawGemsAndChests(ctx, engine, nowMs);
    this.drawEnemies(ctx, engine, nowMs);
    this.drawLightningArcs(ctx, engine);
    this.drawBalls(ctx, engine, nowMs);
    this.drawEnemyBullets(ctx, engine);
    this.drawPlayer(ctx, engine, nowMs);
    this.drawParticles(ctx, engine);
    this.drawFloatingTexts(ctx, engine, nowMs);
    this.drawBanner(ctx, engine);

    ctx.restore();
  }

  drawBackdrop(ctx, engine, nowMs) {
    // 深邃赛博深渊渐变底色
    const grad = ctx.createLinearGradient(0, 0, 0, WORLD.H);
    grad.addColorStop(0, '#050811');
    grad.addColorStop(0.55, '#091021');
    grad.addColorStop(1, '#0c1528');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WORLD.W, WORLD.H);

    // 缓慢流动的深渊星尘光点
    const t = nowMs * 0.001;
    for (const s of this.stars) {
      const y = (s.y + t * s.spd) % WORLD.H;
      ctx.fillStyle = `rgba(116, 224, 255, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 两侧霓虹深渊边界导轨（高连弹时导轨能量发光增强！）
    const comboBoost = Math.min(0.5, (engine.displayBounceCombo || 0) * 0.008);
    const railGrad = ctx.createLinearGradient(0, WORLD.TOP_SAFE, 0, WORLD.H);
    railGrad.addColorStop(0, `rgba(56, 243, 255, ${0.38 + comboBoost})`);
    railGrad.addColorStop(0.6, `rgba(56, 243, 255, ${0.16 + comboBoost * 0.5})`);
    railGrad.addColorStop(1, `rgba(255, 53, 104, ${0.28 + comboBoost * 0.4})`);
    ctx.strokeStyle = railGrad;
    ctx.lineWidth = comboBoost > 0.15 ? 2.6 : 2;

    ctx.beginPath();
    ctx.moveTo(WORLD.WALL_PAD, WORLD.TOP_SAFE - 12);
    ctx.lineTo(WORLD.WALL_PAD, WORLD.H);
    ctx.moveTo(WORLD.W - WORLD.WALL_PAD, WORLD.TOP_SAFE - 12);
    ctx.lineTo(WORLD.W - WORLD.WALL_PAD, WORLD.H);
    // 顶部反射顶栏
    ctx.moveTo(WORLD.WALL_PAD, WORLD.TOP_SAFE - 12);
    ctx.lineTo(WORLD.W - WORLD.WALL_PAD, WORLD.TOP_SAFE - 12);
    ctx.stroke();

    // 底部玩家活动区淡淡光晕
    const zoneGrad = ctx.createLinearGradient(0, WORLD.PLAYER_MIN_Y, 0, WORLD.H);
    zoneGrad.addColorStop(0, 'rgba(56, 243, 255, 0)');
    zoneGrad.addColorStop(1, 'rgba(56, 243, 255, 0.06)');
    ctx.fillStyle = zoneGrad;
    ctx.fillRect(WORLD.WALL_PAD, WORLD.PLAYER_MIN_Y, WORLD.W - WORLD.WALL_PAD * 2, WORLD.H - WORLD.PLAYER_MIN_Y);
  }

  drawWallFlashes(ctx, engine) {
    if (!engine.wallFlashes || engine.wallFlashes.length === 0) return;
    for (const wf of engine.wallFlashes) {
      const alpha = Math.max(0, wf.life / wf.maxLife);
      const halfLen = 28 + (1 - alpha) * 18;
      ctx.save();
      ctx.strokeStyle = wf.color;
      ctx.shadowColor = wf.color;
      ctx.shadowBlur = 14;
      ctx.globalAlpha = alpha * 0.95;
      ctx.lineWidth = 4.5 * alpha + 1.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (wf.side === 'left') {
        ctx.moveTo(WORLD.WALL_PAD, wf.pos - halfLen);
        ctx.lineTo(WORLD.WALL_PAD, wf.pos + halfLen);
      } else if (wf.side === 'right') {
        ctx.moveTo(WORLD.W - WORLD.WALL_PAD, wf.pos - halfLen);
        ctx.lineTo(WORLD.W - WORLD.WALL_PAD, wf.pos + halfLen);
      } else {
        ctx.moveTo(wf.pos - halfLen, WORLD.TOP_SAFE - 12);
        ctx.lineTo(wf.pos + halfLen, WORLD.TOP_SAFE - 12);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  drawDangerLine(ctx, engine, nowMs) {
    // 敌人接近防线时警报线脉冲变红
    let danger = false;
    for (const e of engine.enemies) {
      if (e.y + e.h * 0.5 > WORLD.DANGER_Y - 110) {
        danger = true;
        break;
      }
    }
    const pulse = 0.28 + 0.24 * Math.sin(nowMs * 0.008);
    ctx.save();
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = danger ? `rgba(255, 46, 99, ${pulse + 0.3})` : 'rgba(255, 86, 130, 0.22)';
    ctx.lineWidth = danger ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(WORLD.WALL_PAD, WORLD.DANGER_Y);
    ctx.lineTo(WORLD.W - WORLD.WALL_PAD, WORLD.DANGER_Y);
    ctx.stroke();
    ctx.restore();
  }

  drawPlayer(ctx, engine, nowMs) {
    const p = engine.player;
    const heroColor = engine.hero.color || '#38f3ff';
    const frenzy = p.frenzyTimer > 0;

    // 柔和瞄准虚线
    ctx.save();
    ctx.strokeStyle = frenzy ? 'rgba(255, 216, 77, 0.36)' : 'rgba(56, 243, 255, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 7]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + Math.cos(p.aimAngle) * 145, p.y + Math.sin(p.aimAngle) * 145);
    ctx.stroke();
    ctx.restore();

    // 接球磁吸力场环
    const catchR =
      (p.radius + 24) *
      (engine.hero.mods.catchRadiusMult || 1) *
      engine.skillMods.magnetMult;
    ctx.save();
    ctx.strokeStyle = p.catchFlash > 0
      ? 'rgba(255, 216, 77, 0.85)'
      : frenzy
      ? 'rgba(255, 174, 66, 0.4)'
      : 'rgba(56, 243, 255, 0.16)';
    ctx.lineWidth = p.catchFlash > 0 ? 3 : 1.2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, catchR * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 无敌受击闪烁
    if (p.invuln > 0 && Math.floor(nowMs / 60) % 2 === 0) return;

    // 主体霓虹战机/核心
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.aimAngle + Math.PI / 2);

    ctx.shadowColor = frenzy ? '#ffd84d' : heroColor;
    ctx.shadowBlur = frenzy ? 22 : 14;

    // 机翼菱形轮廓
    ctx.fillStyle = '#0e1b33';
    ctx.strokeStyle = frenzy ? '#ffd84d' : heroColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(16, 12);
    ctx.lineTo(0, 5);
    ctx.lineTo(-16, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 发光能量核心
    ctx.fillStyle = frenzy ? '#fff3a1' : '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -3, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawBalls(ctx, engine, nowMs) {
    const rainbowHue = (nowMs * 0.25) % 360;

    for (const b of engine.balls) {
      const isFused = b.slot.isFused;
      const primary = isFused && b.slot.dmgType === 'rainbow'
        ? `hsl(${(rainbowHue + b.bounces * 28) % 360}, 100%, 64%)`
        : b.slot.color;

      // 能量拖尾
      if (b.trail.length > 1) {
        ctx.save();
        for (let i = 1; i < b.trail.length; i++) {
          const prev = b.trail[i - 1];
          const curr = b.trail[i];
          const frac = i / b.trail.length;
          ctx.strokeStyle = primary;
          ctx.globalAlpha = frac * (b.returning ? 0.22 : 0.48);
          ctx.lineWidth = b.radius * 1.35 * frac;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(curr.x, curr.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 弹珠本体
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.globalAlpha = b.returning ? 0.72 : 1;
      ctx.shadowColor = primary;
      ctx.shadowBlur = isFused ? 18 : b.overcharged ? 15 : 10;

      // 外圈渐变
      const g = ctx.createRadialGradient(-b.radius * 0.25, -b.radius * 0.25, 1, 0, 0, b.radius);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.45, primary);
      g.addColorStop(1, b.slot.secondaryColor || primary);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();

      // 融合球专属旋转光环
      if (isFused) {
        ctx.rotate(b.spin);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius + 3.2, 0, Math.PI * 1.15);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawEnemies(ctx, engine, nowMs) {
    for (const e of engine.enemies) {
      const x = e.x - e.w * 0.5;
      const y = e.y - e.h * 0.5;
      const r = e.isBoss ? 14 : 8;

      ctx.save();
      const fillBase = e.hitFlash > 0
        ? '#ffffff'
        : e.freezeTimer > 0
        ? '#45c4ff'
        : '#121b30';
      const strokeCol = e.hitFlash > 0
        ? '#ffffff'
        : e.freezeTimer > 0
        ? '#b8f3ff'
        : e.color;

      ctx.shadowColor = e.isBoss && e.enraged ? '#ffd84d' : strokeCol;
      ctx.shadowBlur = e.isBoss ? (e.enraged ? 28 : 22) : e.isElite ? 16 : e.isTitan ? 13 : 9;

      // 圆角霓虹装甲砖块
      this.roundRect(ctx, x, y, e.w, e.h, r);
      ctx.fillStyle = fillBase;
      ctx.fill();
      ctx.lineWidth = e.isBoss ? 3.2 : e.isElite || e.isTitan ? 2.5 : 1.8;
      ctx.strokeStyle = e.isBoss && e.enraged && e.hitFlash <= 0 ? '#ffd84d' : strokeCol;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // 重装堡垒专属双层装甲内框
      if (e.isTitan && e.hitFlash <= 0) {
        this.roundRect(ctx, x + 5, y + 5, e.w - 10, e.h - 10, 5);
        ctx.strokeStyle = 'rgba(147, 197, 253, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // 内部霓虹核心纹饰
      if (e.hitFlash <= 0) {
        ctx.fillStyle = e.color;
        ctx.globalAlpha = 0.22;
        this.roundRect(ctx, x + 4, y + 4, e.w - 8, e.h - 8, Math.max(3, r - 3));
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Boss 表情/能量眼（二阶段红金狂暴脉冲）
      if (e.isBoss) {
        const eyePulse = (e.enraged ? 8.5 : 7) + Math.sin(nowMs * (e.enraged ? 0.018 : 0.01)) * 2;
        ctx.fillStyle = e.enraged ? '#ff3568' : '#ffd84d';
        ctx.beginPath();
        ctx.arc(e.x - 34, e.y - 6, eyePulse, 0, Math.PI * 2);
        ctx.arc(e.x + 34, e.y - 6, eyePulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = e.enraged ? '#ffd84d' : '#ffffff';
        ctx.beginPath();
        ctx.arc(e.x, e.y + 12, e.enraged ? 12 : 10, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 敌人血量数字（类《球比伦》直观清晰！）
        ctx.fillStyle = e.hitFlash > 0 ? '#091021' : '#ffffff';
        ctx.font = `700 ${e.isElite ? 13 : e.isTitan ? 11.5 : 10.5}px Orbitron, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const hpLabel = e.hp >= 1000 ? `${(e.hp / 1000).toFixed(1)}k` : `${Math.ceil(e.hp)}`;
        ctx.fillText(hpLabel, e.x, e.y + 1);
      }

      // 底部迷你血条（非 Boss）
      if (!e.isBoss && e.hp < e.maxHp) {
        const bw = e.w - 10;
        const frac = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillRect(x + 5, y + e.h - 6, bw, 3.5);
        ctx.fillStyle = e.accent;
        ctx.fillRect(x + 5, y + e.h - 6, bw * frac, 3.5);
      }

      // 元素异常状态小点（灼烧/中毒/流血/冰冻）
      let badgeX = x + 6;
      const badgeY = y - 4;
      if (e.burnStacks > 0) {
        ctx.fillStyle = '#ff6b2b';
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, 3.5, 0, Math.PI * 2);
        ctx.fill();
        badgeX += 9;
      }
      if (e.poisonStacks > 0) {
        ctx.fillStyle = '#4eff6b';
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, 3.5, 0, Math.PI * 2);
        ctx.fill();
        badgeX += 9;
      }
      if (e.bleedStacks > 0) {
        ctx.fillStyle = '#ff2e63';
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  drawEnemyBullets(ctx, engine) {
    for (const p of engine.enemyBullets) {
      ctx.save();
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  drawGemsAndChests(ctx, engine, nowMs) {
    for (const g of engine.gems) {
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(Math.PI / 4);
      const sz = g.big ? 6 : 4;
      ctx.fillStyle = g.stardust > 0 ? '#ffd84d' : '#38f3ff';
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 8;
      ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
      ctx.restore();
    }

    // 融合核心宝箱（超吸睛霓虹六边形光核）
    for (const c of engine.chests) {
      const scale = 1 + Math.sin(c.pulse) * 0.14;
      const hue = (nowMs * 0.18) % 360;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(scale, scale);

      ctx.shadowColor = `hsl(${hue}, 100%, 62%)`;
      ctx.shadowBlur = 22;
      ctx.fillStyle = '#1b1630';
      ctx.strokeStyle = `hsl(${hue}, 100%, 68%)`;
      ctx.lineWidth = 3;

      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = Math.cos(a) * 18;
        const py = Math.sin(a) * 18;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.font = '16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🧪', 0, 1);

      ctx.font = '700 9px Noto Sans SC, sans-serif';
      ctx.fillStyle = '#ffe88a';
      ctx.fillText('融合核心', 0, 26);
      ctx.restore();
    }
  }

  drawLightningArcs(ctx, engine) {
    for (const arc of engine.lightningArcs) {
      const alpha = arc.life / arc.maxLife;
      ctx.save();
      ctx.strokeStyle = arc.color;
      ctx.shadowColor = arc.color;
      ctx.shadowBlur = 14;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 2.6;

      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      const segs = 4;
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const mx = arc.x1 + (arc.x2 - arc.x1) * t + (Math.random() - 0.5) * 20;
        const my = arc.y1 + (arc.y2 - arc.y1) * t + (Math.random() - 0.5) * 20;
        ctx.lineTo(mx, my);
      }
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawLaserBeams(ctx, engine) {
    for (const beam of engine.laserBeams) {
      const alpha = beam.life / beam.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha * 0.9;
      ctx.shadowColor = beam.color;
      ctx.shadowBlur = 18;

      if (beam.horizontal) {
        ctx.fillStyle = beam.color;
        ctx.fillRect(WORLD.WALL_PAD, beam.pos - beam.width * 0.5, WORLD.W - WORLD.WALL_PAD * 2, beam.width);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(WORLD.WALL_PAD, beam.pos - beam.width * 0.2, WORLD.W - WORLD.WALL_PAD * 2, beam.width * 0.4);
      } else {
        ctx.fillStyle = beam.color;
        ctx.fillRect(beam.pos - beam.width * 0.5, WORLD.TOP_SAFE - 12, beam.width, WORLD.H - WORLD.TOP_SAFE);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(beam.pos - beam.width * 0.2, WORLD.TOP_SAFE - 12, beam.width * 0.4, WORLD.H - WORLD.TOP_SAFE);
      }
      ctx.restore();
    }
  }

  drawShockwaves(ctx, engine) {
    for (const s of engine.shockwaves) {
      const alpha = s.life / s.maxLife;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = s.lineWidth * alpha + 0.8;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawParticles(ctx, engine) {
    for (const p of engine.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha + 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // ==================== 分层伤害飘字（含炫彩流光大数字！） ====================
  drawFloatingTexts(ctx, engine, nowMs) {
    for (const ft of engine.floatingTexts) {
      const prog = 1 - ft.life / ft.maxLife;
      const alpha = prog < 0.72 ? 1 : 1 - (prog - 0.72) / 0.28;

      // 弹性弹出缩放曲线
      let popScale = 1;
      if (prog < 0.16) {
        const k = prog / 0.16;
        popScale = 0.5 + k * (ft.tier === 'rainbow' ? 1.15 : ft.tier === 'crit' ? 0.9 : 0.65);
      } else if (prog < 0.32) {
        const k = (prog - 0.16) / 0.16;
        const peak = ft.tier === 'rainbow' ? 1.65 : ft.tier === 'crit' ? 1.4 : 1.15;
        popScale = peak - (peak - 1) * k;
      }

      const baseSize =
        ft.tier === 'rainbow'
          ? 27
          : ft.tier === 'crit'
          ? 21
          : ft.tier === 'info'
          ? 13
          : 15;

      ctx.save();
      ctx.translate(ft.x, ft.y);
      ctx.scale(popScale, popScale);
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${baseSize}px Orbitron, "Noto Sans SC", sans-serif`;

      if (ft.tier === 'rainbow') {
        // 炫彩霓虹动态渐变大数字！
        const hue = (ft.hueOffset + nowMs * 0.55) % 360;
        const grad = ctx.createLinearGradient(-44, -12, 44, 12);
        grad.addColorStop(0, `hsl(${hue}, 100%, 66%)`);
        grad.addColorStop(0.5, `hsl(${(hue + 115) % 360}, 100%, 68%)`);
        grad.addColorStop(1, `hsl(${(hue + 230) % 360}, 100%, 66%)`);
        ctx.shadowColor = `hsl(${hue}, 100%, 58%)`;
        ctx.shadowBlur = 16;
        ctx.lineWidth = 4.2;
        ctx.strokeStyle = '#090d18';
        ctx.strokeText(ft.text, 0, 0);
        ctx.fillStyle = grad;
        ctx.fillText(ft.text, 0, 0);
      } else {
        const col = DAMAGE_COLORS[ft.tier] || '#ffffff';
        ctx.lineWidth = ft.tier === 'crit' ? 3.5 : 2.6;
        ctx.strokeStyle = 'rgba(5, 8, 16, 0.92)';
        if (ft.tier === 'crit') {
          ctx.shadowColor = '#ffd84d';
          ctx.shadowBlur = 10;
        }
        ctx.strokeText(ft.text, 0, 0);
        ctx.fillStyle = col;
        ctx.fillText(ft.text, 0, 0);
      }

      ctx.restore();
    }
  }

  drawBanner(ctx, engine) {
    if (engine.bannerTimer <= 0 || !engine.bannerText) return;
    const alpha = Math.min(1, engine.bannerTimer * 1.4);
    const by = WORLD.H * 0.48;
    ctx.save();
    ctx.globalAlpha = alpha * 0.92;
    ctx.fillStyle = 'rgba(7, 12, 24, 0.82)';
    this.roundRect(ctx, 56, by - 18, WORLD.W - 112, 36, 18);
    ctx.fill();
    ctx.strokeStyle = engine.bannerColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = engine.bannerColor;
    ctx.font = '900 13px "Noto Sans SC", Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(engine.bannerText, WORLD.W / 2, by);
    ctx.restore();
  }

  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
