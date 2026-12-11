import {
  WORLD,
  HEROES,
  DIFFICULTIES,
  DIFFICULTY_MAP,
  BASE_ORBS,
  BASE_ORB_IDS,
  FUSION_MAP,
  PASSIVES,
  ENEMY_TYPES,
  getFusionKey,
} from './config.js';

const MAX_ACTIVE_BALLS = 96;
const MAX_ENEMIES = 38;
const MAX_PARTICLES = 300;
const MAX_FLOAT_TEXTS = 115;

let nextUid = 1;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function distSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export class GameEngine {
  constructor({ store, sound, haptics, callbacks }) {
    this.store = store;
    this.sound = sound;
    this.haptics = haptics;
    this.cb = callbacks; // onHudUpdate, onLevelUp, onFusion, onBossVictory, onGameOver

    this.state = 'idle'; // idle | playing | paused | modal | gameover
    this.time = 0;
    this.shake = 0;
    this.hitstop = 0;

    this.resetWorldState();
  }

  resetWorldState() {
    this.hero = HEROES[0];
    this.difficulty = DIFFICULTIES[0];
    this.skillMods = this.store.getSkillModifiers();

    this.player = {
      x: WORLD.W / 2,
      y: WORLD.PLAYER_MAX_Y - 36,
      radius: 16,
      hp: 100,
      maxHp: 100,
      invuln: 0,
      aimAngle: -Math.PI / 2,
      frenzyTimer: 0,
      catchFlash: 0,
      catchStreak: 0,
      overchargeShots: 0,
      sweepTime: 0,
    };

    this.orbs = [];
    this.passives = {};
    this.balls = [];
    this.enemies = [];
    this.enemyBullets = [];
    this.gems = [];
    this.chests = [];
    this.particles = [];
    this.shockwaves = [];
    this.lightningArcs = [];
    this.laserBeams = [];
    this.wallFlashes = [];
    this.floatingTexts = [];

    this.wave = 1;
    this.waveTimer = 0;
    this.reinforceTimer = 0;
    this.bossSummonTimer = 0;
    this.waveSpawnedCount = 0;
    this.endlessMode = false;
    this.bossSpawned = false;
    this.bossRef = null;

    this.level = 1;
    this.xp = 0;
    this.xpNext = 55;
    this.rerollsLeft = 1;

    this.runStardust = 0;
    this.totalKills = 0;
    this.totalDamage = 0;
    this.bestSingleHit = 0;
    this.maxBounceCombo = 0;
    this.displayBounceCombo = 0;
    this.comboDecayTimer = 0;
    this.fusionsDone = 0;

    this.hintTimer = 5.5;
    this.hudSyncAccum = 0;
    this.bannerText = '';
    this.bannerTimer = 0;
    this.bannerColor = '#38f3ff';

    // 键盘移动辅助状态
    this.keys = { left: false, right: false, up: false, down: false };
    this.dragActive = false;
    this.aimOffsetX = 0;
  }

  startRun(heroId, difficultyId) {
    this.resetWorldState();
    this.hero = HEROES.find(h => h.id === heroId) || HEROES[0];
    const diffKey = difficultyId || this.store.data.selectedDifficulty || 'normal';
    this.difficulty = DIFFICULTY_MAP[diffKey] || DIFFICULTIES[0];
    this.skillMods = this.store.getSkillModifiers();

    const maxHp = 100 + this.skillMods.maxHpBonus + (this.hero.mods.maxHpBonus || 0);
    this.player.maxHp = maxHp;
    this.player.hp = maxHp;
    this.rerollsLeft = this.skillMods.startingRerolls;

    // 装备初始弹珠
    this.addBaseOrb(this.hero.startOrb);

    // 立即刷出第一波高密度阵型
    this.spawnWave(1);
    const diffTag = this.difficulty.id === 'normal' ? '' : ` · ${this.difficulty.name}模式`;
    this.showBanner(`WAVE 1 · 潜入深渊${diffTag}`, this.difficulty.color);
    this.state = 'playing';
    this.time = 0;
    this.emitHud();
  }

  addBaseOrb(orbId) {
    const existing = this.orbs.find(o => !o.isFused && o.id === orbId);
    if (existing) {
      if (existing.level < 3) existing.level += 1;
      return existing;
    }
    const def = BASE_ORBS[orbId];
    if (!def) return null;
    const slot = {
      uid: nextUid++,
      id: def.id,
      name: def.name,
      icon: def.icon,
      color: def.color,
      secondaryColor: def.glow,
      dmgType: def.dmgType,
      level: 1,
      isFused: false,
      effects: [def.id],
      baseDamage: def.baseDamage,
      speed: def.speed,
      radius: def.radius,
      maxBounces: def.maxBounces,
      cooldown: def.cooldown,
      timer: 0.15,
    };
    this.orbs.push(slot);
    return slot;
  }

  addPassive(passiveId) {
    this.passives[passiveId] = (this.passives[passiveId] || 0) + 1;
  }

  getPassiveLv(id) {
    return this.passives[id] || 0;
  }

  getMaxOrbSlots() {
    return this.skillMods.maxOrbSlots;
  }

  showBanner(text, color = '#38f3ff') {
    this.bannerText = text;
    this.bannerTimer = 2.4;
    this.bannerColor = color;
  }

  // ==================== 输入控制（单手绝对顺滑） ====================
  movePlayerBy(dx, dy) {
    if (this.state !== 'playing') return;
    const speedBoost = this.hero.mods.speedMult || 1;
    this.player.x = clamp(
      this.player.x + dx * speedBoost,
      WORLD.WALL_PAD + this.player.radius,
      WORLD.W - WORLD.WALL_PAD - this.player.radius
    );
    this.player.y = clamp(
      this.player.y + dy * speedBoost,
      WORLD.PLAYER_MIN_Y,
      WORLD.PLAYER_MAX_Y
    );
    this.aimOffsetX = clamp(this.aimOffsetX + dx * 0.012, -0.78, 0.78);
    if (this.hintTimer > 0.6) this.hintTimer = 0.6;
  }

  // ==================== 主循环更新 ====================
  update(dt) {
    if (this.state !== 'playing') return;

    // 轻微顿帧（仅极短瞬时感）
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }

    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);
    if (this.hintTimer > 0) this.hintTimer = Math.max(0, this.hintTimer - dt);
    if (this.bannerTimer > 0) this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    if (this.player.invuln > 0) this.player.invuln = Math.max(0, this.player.invuln - dt);
    if (this.player.frenzyTimer > 0) this.player.frenzyTimer = Math.max(0, this.player.frenzyTimer - dt);
    if (this.player.catchFlash > 0) this.player.catchFlash = Math.max(0, this.player.catchFlash - dt);

    if (this.comboDecayTimer > 0) {
      this.comboDecayTimer -= dt;
      if (this.comboDecayTimer <= 0) this.displayBounceCombo = 0;
    }

    this.updateKeyboardMove(dt);
    this.updateAiming(dt);
    this.updateFiring(dt);
    this.updateBalls(dt);
    this.updateEnemies(dt);
    this.updateEnemyBullets(dt);
    this.updateGemsAndChests(dt);
    this.updateWaveProgression(dt);
    this.updateEffects(dt);

    this.hudSyncAccum += dt;
    if (this.hudSyncAccum >= 0.08) {
      this.hudSyncAccum = 0;
      this.emitHud();
    }
  }

  updateKeyboardMove(dt) {
    let mx = 0;
    let my = 0;
    if (this.keys.left) mx -= 1;
    if (this.keys.right) mx += 1;
    if (this.keys.up) my -= 1;
    if (this.keys.down) my += 1;
    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      const spd = 330 * (this.hero.mods.speedMult || 1);
      this.movePlayerBy((mx / len) * spd * dt, (my / len) * spd * dt);
    }
  }

  updateAiming(dt) {
    const smartAim = this.store.data.settings.smartAim;
    if (smartAim && this.enemies.length > 0) {
      // 优先瞄准位置最靠下（威胁最大）或距离最近的敌人
      let best = null;
      let bestScore = -Infinity;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
        const score = e.y * 1.35 - d * 0.45 + (e.isBoss ? 120 : e.isElite ? 60 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = e;
        }
      }
      if (best) {
        let targetAngle = Math.atan2(best.y - this.player.y, best.x - this.player.x);
        // 限制向上方合理扇区
        targetAngle = clamp(targetAngle, -Math.PI + 0.25, -0.25);
        const diff = targetAngle - this.player.aimAngle;
        this.player.aimAngle += diff * Math.min(1, dt * 11);
        return;
      }
    }

    // 扫射/手动模式：轻微自然摆动 + 玩家滑动偏移
    this.player.sweepTime += dt;
    const sweep = Math.sin(this.player.sweepTime * 2.1) * 0.28 + this.aimOffsetX * 0.5;
    this.aimOffsetX *= Math.pow(0.25, dt);
    const desired = clamp(-Math.PI / 2 + sweep, -Math.PI + 0.28, -0.28);
    this.player.aimAngle += (desired - this.player.aimAngle) * Math.min(1, dt * 9);
  }

  updateFiring(dt) {
    const rapidMult = 1 + this.getPassiveLv('rapid_reload') * 0.18;
    const heroFireMult = this.hero.mods.fireRateMult || 1;
    const frenzyMult = this.player.frenzyTimer > 0 ? 1.38 : 1;
    const rateMult = rapidMult * heroFireMult * frenzyMult;

    for (let i = 0; i < this.orbs.length; i++) {
      const slot = this.orbs[i];
      slot.timer -= dt * rateMult;
      if (slot.timer <= 0) {
        slot.timer = slot.cooldown;
        this.fireOrbSlot(slot, i);
      }
    }
  }

  fireOrbSlot(slot, slotIdx) {
    if (this.balls.length >= MAX_ACTIVE_BALLS) return;

    const overcharged = this.player.overchargeShots > 0;
    if (overcharged) this.player.overchargeShots -= 1;

    const speedMult =
      (1 + this.getPassiveLv('rapid_reload') * 0.1) * (overcharged ? 1.18 : 1);
    const maxBounces =
      slot.maxBounces +
      this.skillMods.bounceBonus +
      (this.hero.mods.bounceBonus || 0) +
      this.getPassiveLv('ricochet_amp') +
      (slot.level - 1);

    // 轻微扇形散射，多颗球时不会完全重叠
    const spreadBase = (slotIdx - (this.orbs.length - 1) / 2) * 0.085;
    const angle = this.player.aimAngle + spreadBase + (Math.random() - 0.5) * 0.05;
    const spd = slot.speed * speedMult;

    this.balls.push({
      x: this.player.x + Math.cos(angle) * 14,
      y: this.player.y + Math.sin(angle) * 14,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      radius: slot.radius,
      slot,
      isSub: false,
      overcharged,
      bounces: 0,
      maxBounces,
      life: 11.5,
      returning: false,
      trail: [],
      spin: 0,
      hitCooldowns: new Map(),
    });

    // 额外共鸣子球（来自技能树 / 英雄 / 并行发射器被动）
    const extraSubs =
      this.skillMods.extraSubBalls +
      (this.hero.mods.extraSubBalls || 0) +
      this.getPassiveLv('multi_shot');

    if (extraSubs > 0 && slotIdx === 0) {
      for (let k = 0; k < extraSubs; k++) {
        if (this.balls.length >= MAX_ACTIVE_BALLS) break;
        const subAngle = angle + (k % 2 === 0 ? 1 : -1) * (0.14 + Math.floor(k / 2) * 0.09);
        const subSpd = spd * 1.06;
        this.balls.push({
          x: this.player.x,
          y: this.player.y - 10,
          vx: Math.cos(subAngle) * subSpd,
          vy: Math.sin(subAngle) * subSpd,
          radius: Math.max(5.5, slot.radius * 0.65),
          slot,
          isSub: true,
          overcharged,
          bounces: 0,
          maxBounces: Math.max(6, Math.floor(maxBounces * 0.72)),
          life: 6.2,
          returning: false,
          trail: [],
          spin: 0,
          hitCooldowns: new Map(),
        });
      }
    }
  }

  // ==================== 物理弹射（子步防穿透 + 精准法线反弹） ====================
  updateBalls(dt) {
    const catchRadius =
      (this.player.radius + 26) *
      (this.hero.mods.catchRadiusMult || 1) *
      this.skillMods.magnetMult;

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.life -= dt;
      b.spin += dt * 10;

      // 衰减单敌碰撞冷却
      for (const [eid, t] of b.hitCooldowns) {
        if (t <= dt) b.hitCooldowns.delete(eid);
        else b.hitCooldowns.set(eid, t - dt);
      }

      if (b.life <= 0) {
        this.balls.splice(i, 1);
        continue;
      }

      // 记录发光拖尾
      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > (b.isSub ? 6 : 11)) b.trail.shift();

      // 返航模式：柔和朝玩家滑落，让玩家能接住加速！
      if (b.returning) {
        const dx = this.player.x - b.x;
        const dy = this.player.y - b.y;
        const d = Math.hypot(dx, dy) || 1;
        const retSpd = 540;
        b.vx += ((dx / d) * retSpd - b.vx) * Math.min(1, dt * 8);
        b.vy += ((dy / d) * retSpd - b.vy) * Math.min(1, dt * 8);
        b.x += b.vx * dt;
        b.y += b.vy * dt;

        if (d <= catchRadius) {
          this.onCatchBall(b);
          this.balls.splice(i, 1);
          continue;
        }
        if (b.y > WORLD.H + 30) {
          this.balls.splice(i, 1);
        }
        continue;
      }

      // 子步推进，防止高速球穿墙穿怪
      const speed = Math.hypot(b.vx, b.vy);
      const stepDist = Math.max(3, b.radius * 0.65);
      const steps = clamp(Math.ceil((speed * dt) / stepDist), 1, 8);
      const subDt = dt / steps;
      let removed = false;

      for (let s = 0; s < steps; s++) {
        b.x += b.vx * subDt;
        b.y += b.vy * subDt;

        // 左右墙壁反弹（强化乒乓回弹反馈与墙面光闪）
        if (b.x - b.radius < WORLD.WALL_PAD) {
          b.x = WORLD.WALL_PAD + b.radius;
          b.vx = Math.abs(b.vx);
          this.onWallBounce(b, 'left', b.y);
        } else if (b.x + b.radius > WORLD.W - WORLD.WALL_PAD) {
          b.x = WORLD.W - WORLD.WALL_PAD - b.radius;
          b.vx = -Math.abs(b.vx);
          this.onWallBounce(b, 'right', b.y);
        }

        // 顶部天花板反弹
        if (b.y - b.radius < WORLD.TOP_SAFE - 12) {
          b.y = WORLD.TOP_SAFE - 12 + b.radius;
          b.vy = Math.abs(b.vy);
          this.onWallBounce(b, 'top', b.x);
        }

        // 底部回收 / 接球判定
        if (b.vy > 0 && b.y > WORLD.PLAYER_MIN_Y - 20) {
          if (distSq(b.x, b.y, this.player.x, this.player.y) <= catchRadius * catchRadius) {
            this.onCatchBall(b);
            this.balls.splice(i, 1);
            removed = true;
            break;
          }
        }
        if (b.y + b.radius > WORLD.H - 6 && b.vy > 0) {
          this.balls.splice(i, 1);
          removed = true;
          break;
        }

        // 与敌人碰撞检测（Circle vs AABB）
        for (let j = 0; j < this.enemies.length; j++) {
          const e = this.enemies[j];
          if (e.dead || b.hitCooldowns.has(e.uid)) continue;

          const halfW = e.w * 0.5;
          const halfH = e.h * 0.5;
          const closestX = clamp(b.x, e.x - halfW, e.x + halfW);
          const closestY = clamp(b.y, e.y - halfH, e.y + halfH);
          const dx = b.x - closestX;
          const dy = b.y - closestY;
          const d2 = dx * dx + dy * dy;

          if (d2 <= b.radius * b.radius) {
            // 计算精确反弹法线
            if (Math.abs(dx) > Math.abs(dy)) {
              b.vx = dx >= 0 ? Math.abs(b.vx) : -Math.abs(b.vx);
              b.x = closestX + (dx >= 0 ? b.radius + 0.5 : -(b.radius + 0.5));
            } else {
              b.vy = dy >= 0 ? Math.abs(b.vy) : -Math.abs(b.vy);
              b.y = closestY + (dy >= 0 ? b.radius + 0.5 : -(b.radius + 0.5));
            }

            // 防止纯水平卡死
            if (Math.abs(b.vy) < speed * 0.16) {
              b.vy = (b.vy >= 0 ? 1 : -1) * speed * 0.24;
              const n = Math.hypot(b.vx, b.vy) || 1;
              b.vx = (b.vx / n) * speed;
              b.vy = (b.vy / n) * speed;
            }

            b.hitCooldowns.set(e.uid, 0.05);
            this.onBallHitEnemy(b, e);

            if (b.bounces >= b.maxBounces) {
              if (b.isSub) {
                this.balls.splice(i, 1);
                removed = true;
              } else {
                b.returning = true;
              }
              break;
            }
          }
        }
        if (removed || b.returning) break;
      }
    }
  }

  onWallBounce(b, side = 'left', pos = 200) {
    this.sound.playWallBounce(b.bounces);
    const sparkCount = b.bounces >= 6 ? 6 : 4;
    this.spawnParticles(b.x, b.y, b.slot.color, sparkCount, 125);
    if (this.wallFlashes.length < 28) {
      this.wallFlashes.push({
        side,
        pos,
        color: b.slot.isFused ? '#ffd84d' : b.slot.color,
        life: 0.22,
        maxLife: 0.22,
      });
    }
    // 防止在墙间无限水平来回
    const spd = Math.hypot(b.vx, b.vy);
    if (Math.abs(b.vy) < spd * 0.14) {
      b.vy += (b.vy >= 0 ? 1 : -1) * spd * 0.15;
    }
  }

  onCatchBall(b) {
    if (!b.isSub) {
      b.slot.timer = Math.min(b.slot.timer, 0.04);
      this.player.overchargeShots = Math.min(4, this.player.overchargeShots + 1);
    }
    this.player.catchFlash = 0.25;
    this.player.catchStreak += 1;

    const frenzyLv = this.getPassiveLv('catch_frenzy');
    if (frenzyLv > 0) {
      this.player.frenzyTimer = Math.max(this.player.frenzyTimer, 1.5 + frenzyLv * 0.4);
    }

    this.sound.playCatch();
    this.haptics.tick();
    this.spawnShockwave(this.player.x, this.player.y, 38, '#38f3ff', 2.5);
    if (this.player.catchStreak % 3 === 0) {
      this.addFloatingText(this.player.x, this.player.y - 26, '接球充能!', 'info');
    }
  }

  // ==================== 命中结算 + 元素联动 + 炫彩大数字 ====================
  onBallHitEnemy(b, e) {
    b.bounces += 1;
    this.displayBounceCombo += 1;
    this.comboDecayTimer = 2.0;
    if (this.displayBounceCombo > this.maxBounceCombo) {
      this.maxBounceCombo = this.displayBounceCombo;
    }

    const slot = b.slot;
    const levelMult = 1 + (slot.level - 1) * 0.42;
    const subMult = b.isSub ? 0.58 : 1.0;
    const bounceScale =
      0.07 + this.skillMods.bounceScaleBonus + this.getPassiveLv('ricochet_amp') * 0.14;
    const bounceMult = 1 + (b.bounces - 1) * bounceScale;
    const fusionMult = slot.isFused ? this.skillMods.fusionDamageMult : 1.0;

    let dmg =
      slot.baseDamage *
      levelMult *
      subMult *
      bounceMult *
      this.skillMods.damageMult *
      fusionMult *
      (b.overcharged ? 1.2 : 1.0);

    // 暴击与炫彩超暴击判定
    const critChance =
      0.14 +
      this.skillMods.critChanceBonus +
      (this.hero.mods.critBonus || 0) +
      this.getPassiveLv('crit_core') * 0.1 +
      (this.player.frenzyTimer > 0 && this.getPassiveLv('catch_frenzy') > 0 ? 0.45 : 0) +
      (b.overcharged ? 0.2 : 0);

    const critMult =
      1.75 + this.skillMods.critDamageBonus + this.getPassiveLv('crit_core') * 0.35;

    let tier = slot.dmgType;
    const isCrit = Math.random() < critChance;
    const superCritChance =
      Math.max(0, critChance - 0.85) +
      this.skillMods.superCritThresholdBonus +
      (b.bounces >= 8 ? 0.24 : 0) +
      (slot.isFused ? 0.18 : 0);
    const isSuperCrit = isCrit && (Math.random() < superCritChance || slot.dmgType === 'rainbow');

    if (isSuperCrit) {
      dmg *= critMult * 1.55;
      tier = 'rainbow';
    } else if (isCrit) {
      dmg *= critMult;
      tier = 'crit';
    }

    // 冰冻碎冰爆发判定
    if (e.freezeTimer > 0) {
      const shatterBonus = slot.effects.includes('thermal_detonate') ? 2.6 : 1.85;
      dmg *= shatterBonus;
      e.freezeTimer = 0;
      tier = 'rainbow';
      this.sound.playElement('shatter');
      this.spawnParticles(e.x, e.y, '#99f3ff', 14, 210);
      this.spawnShockwave(e.x, e.y, 62, '#7ce8ff', 3);
      this.addFloatingText(e.x, e.y - 24, '碎冰破甲!', 'frost');
    }

    this.applyDamage(e, dmg, tier, b.bounces);

    // 暴击吸血（嗜血球）
    if (slot.effects.includes('blood') && (isCrit || isSuperCrit)) {
      const healAmt = slot.effects.includes('vamp_chain') ? 4 : 2;
      this.healPlayer(healAmt);
    }

    // 触发所有元素与融合特效
    this.triggerOrbEffects(b, e, dmg);
  }

  triggerOrbEffects(b, target, baseDmg) {
    const slot = b.slot;
    const fx = slot.effects;
    const lv = slot.level;

    // 🔥 烈焰：范围爆燃 + 灼烧 DoT
    if (fx.includes('fire')) {
      target.burnStacks = Math.min(12, target.burnStacks + lv + (slot.isFused ? 2 : 0));
      target.burnTimer = 3.5;
      const rad = fx.includes('mega_nuke') ? 115 : 58 + lv * 10;
      this.spawnShockwave(target.x, target.y, rad, '#ff6b2b', 2.4);
      this.spawnParticles(target.x, target.y, '#ff8c38', 7, 150);
      this.aoeDamage(target.x, target.y, rad, baseDmg * 0.42, 'fire', target.uid);
    }

    // ⚡ 雷霆：连锁闪电跳跃
    if (fx.includes('lightning')) {
      const chains = (fx.includes('plasma_nova') ? 5 : 2 + lv) - (b.isSub ? 1 : 0);
      this.triggerChainLightning(
        target,
        Math.max(1, chains),
        baseDmg * (fx.includes('plasma_nova') ? 0.65 : 0.48),
        fx.includes('vamp_chain') ? '#ff3568' : '#38f3ff',
        fx.includes('vamp_chain')
      );
    }

    // ❄️ 极寒：减速与冻结
    if (fx.includes('frost')) {
      target.chillTimer = 3.2;
      const freezeChance = 0.22 + lv * 0.08 + (fx.includes('shatter_storm') ? 0.2 : 0);
      if (Math.random() < freezeChance) {
        target.freezeTimer = target.isBoss ? 0.9 : 2.0;
        this.spawnParticles(target.x, target.y, '#99f3ff', 6, 110);
      }
    }

    // ☠️ 剧毒：叠毒（炼狱毒火立即引燃结算）
    if (fx.includes('poison')) {
      target.poisonStacks = Math.min(25, target.poisonStacks + lv + (slot.isFused ? 2 : 0));
      if (fx.includes('blight_ignite') && target.poisonStacks >= 3) {
        const popDmg = target.poisonStacks * (14 + this.wave * 2.5);
        this.applyDamage(target, popDmg, 'rainbow', b.bounces);
        this.sound.playElement('poison');
        this.spawnShockwave(target.x, target.y, 72, '#4eff6b', 3);
      }
    }

    // 🩸 嗜血：叠加流血
    if (fx.includes('blood')) {
      target.bleedStacks = Math.min(18, target.bleedStacks + lv + (slot.isFused ? 2 : 0));
      this.spawnParticles(target.x, target.y, '#ff2e63', 5, 130);
    }

    // 🔪 分裂：生成高速子球
    if (fx.includes('split') && !b.isSub && this.balls.length < MAX_ACTIVE_BALLS - 2) {
      const count = lv >= 3 || slot.isFused ? 2 : 1;
      for (let k = 0; k < count; k++) {
        if (this.balls.length >= MAX_ACTIVE_BALLS) break;
        const ang = Math.atan2(b.vy, b.vx) + (k === 0 ? 0.55 : -0.55);
        const spd = Math.hypot(b.vx, b.vy) * 1.05;
        this.balls.push({
          x: b.x,
          y: b.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          radius: 5.5,
          slot,
          isSub: true,
          overcharged: false,
          bounces: 0,
          maxBounces: 4 + lv,
          life: 3.0,
          returning: false,
          trail: [],
          spin: 0,
          hitCooldowns: new Map([[target.uid, 0.12]]),
        });
      }
    }

    // 💠 棱镜激光：穿透行/十字光束
    if (fx.includes('laser')) {
      const isCross = fx.includes('cross_beam');
      this.triggerLaser(target.x, target.y, baseDmg * 0.65, slot.color, isCross, fx.includes('frost'));
    }

    // 💥 重锤核爆：强击退 + 巨型冲击波
    if (fx.includes('bomb')) {
      if (!target.isBoss) target.y = Math.max(WORLD.TOP_SAFE + 10, target.y - 11);
      const rad = fx.includes('mega_nuke') ? 132 : 76 + lv * 14;
      const tier = fx.includes('mega_nuke') ? 'rainbow' : 'bomb';
      this.sound.playElement(fx.includes('mega_nuke') ? 'nuke' : 'bomb');
      this.shake = Math.max(this.shake, fx.includes('mega_nuke') ? 10 : 5.5);
      this.spawnShockwave(target.x, target.y, rad, fx.includes('mega_nuke') ? '#ffd84d' : '#ffbe3d', 4);
      this.spawnParticles(target.x, target.y, '#ffd84d', 14, 240);
      this.aoeDamage(target.x, target.y, rad, baseDmg * (fx.includes('mega_nuke') ? 0.85 : 0.55), tier, target.uid);
    }

    // 🌋 热能碎裂专属百分比引爆
    if (fx.includes('thermal_detonate') && Math.random() < 0.45) {
      const pctDmg = Math.min(target.maxHp * 0.12, baseDmg * 2.1);
      this.applyDamage(target, pctDmg, 'rainbow', b.bounces + 3);
      this.spawnShockwave(target.x, target.y, 88, '#ff5e3a', 3.5);
    }
  }

  triggerChainLightning(origin, jumps, dmg, color, healOnJump) {
    this.sound.playElement('lightning');
    let curr = origin;
    const visited = new Set([origin.uid]);

    for (let j = 0; j < jumps; j++) {
      let nearest = null;
      let bestD2 = 175 * 175;
      for (const e of this.enemies) {
        if (e.dead || visited.has(e.uid)) continue;
        const d2 = distSq(curr.x, curr.y, e.x, e.y);
        if (d2 < bestD2) {
          bestD2 = d2;
          nearest = e;
        }
      }
      if (!nearest) break;
      visited.add(nearest.uid);
      this.lightningArcs.push({
        x1: curr.x,
        y1: curr.y,
        x2: nearest.x,
        y2: nearest.y,
        color,
        life: 0.16,
        maxLife: 0.16,
      });
      this.applyDamage(nearest, dmg, 'lightning', j + 2);
      if (healOnJump && Math.random() < 0.25) this.healPlayer(1);
      curr = nearest;
    }
  }

  triggerLaser(x, y, dmg, color, isCross, applyFrost) {
    this.sound.playElement('laser');
    // 水平激光
    this.laserBeams.push({
      horizontal: true,
      pos: y,
      color,
      width: isCross ? 24 : 16,
      life: 0.2,
      maxLife: 0.2,
    });
    if (isCross) {
      this.laserBeams.push({
        horizontal: false,
        pos: x,
        color,
        width: 24,
        life: 0.2,
        maxLife: 0.2,
      });
    }

    for (const e of this.enemies) {
      if (e.dead) continue;
      const hitH = Math.abs(e.y - y) <= e.h * 0.5 + 14;
      const hitV = isCross && Math.abs(e.x - x) <= e.w * 0.5 + 14;
      if (hitH || hitV) {
        if (applyFrost) e.freezeTimer = Math.max(e.freezeTimer, e.isBoss ? 0.5 : 1.4);
        this.applyDamage(e, dmg, isCross ? 'rainbow' : 'laser', 4);
      }
    }
  }

  aoeDamage(cx, cy, radius, dmg, tier, excludeUid) {
    const r2 = radius * radius;
    for (const e of this.enemies) {
      if (e.dead || e.uid === excludeUid) continue;
      if (distSq(cx, cy, e.x, e.y) <= r2) {
        this.applyDamage(e, dmg, tier, 1);
      }
    }
  }

  applyDamage(e, rawDmg, tier = 'normal', bounceIdx = 0) {
    if (e.dead) return;
    const dmg = Math.max(1, Math.round(rawDmg));
    e.hp -= dmg;
    e.hitFlash = 0.11;
    this.totalDamage += dmg;
    if (dmg > this.bestSingleHit) this.bestSingleHit = dmg;

    this.addFloatingText(
      e.x + (Math.random() - 0.5) * 26,
      e.y - e.h * 0.3 + (Math.random() - 0.5) * 12,
      this.formatDmgNumber(dmg, tier),
      tier
    );

    this.sound.playHit(bounceIdx, tier);
    if (tier === 'rainbow') {
      this.shake = Math.max(this.shake, 6.5);
      this.haptics.rainbow();
      this.spawnParticles(e.x, e.y, '#ffd84d', 8, 190);
    } else if (tier === 'crit') {
      this.shake = Math.max(this.shake, 3);
      this.haptics.crit();
    } else {
      this.haptics.tick();
    }

    if (e.hp <= 0) {
      this.killEnemy(e);
    }
  }

  formatDmgNumber(n, tier) {
    let text = n >= 10000 ? `${(n / 1000).toFixed(1)}K` : `${n}`;
    if (tier === 'rainbow') return `✦${text}!`;
    if (tier === 'crit') return `${text}!`;
    return text;
  }

  killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    this.totalKills += 1;

    this.sound.playKill(e.isBoss || e.isElite);
    this.spawnParticles(e.x, e.y, e.color, e.isBoss ? 48 : e.isElite ? 26 : 12, e.isBoss ? 320 : 190);
    this.spawnShockwave(e.x, e.y, e.isBoss ? 190 : e.isElite ? 95 : 40, e.color, e.isBoss ? 6 : 2.5);

    // ☠️ 中毒目标死亡触发毒爆传染
    if (e.poisonStacks > 0) {
      const poisonPop = e.poisonStacks * (12 + this.wave * 2);
      this.spawnShockwave(e.x, e.y, 76, '#4eff6b', 3);
      for (const other of this.enemies) {
        if (other.dead) continue;
        if (distSq(e.x, e.y, other.x, other.y) <= 78 * 78) {
          other.poisonStacks = Math.min(25, other.poisonStacks + Math.ceil(e.poisonStacks * 0.6));
          this.applyDamage(other, poisonPop, 'poison', 2);
        }
      }
    }

    // 裂变怪分裂出 2 个微型碎片
    if (e.splits) {
      for (const dir of [-1, 1]) {
        this.spawnEnemy('mini', clamp(e.x + dir * 24, 30, WORLD.W - 30), e.y, this.wave);
      }
    }

    // 掉落经验宝石与星尘
    const gemCount = e.isBoss ? 12 : e.isElite ? 6 : 1;
    for (let k = 0; k < gemCount; k++) {
      this.gems.push({
        x: e.x + (Math.random() - 0.5) * (e.isBoss ? 70 : 18),
        y: e.y + (Math.random() - 0.5) * (e.isBoss ? 50 : 18),
        vx: (Math.random() - 0.5) * 80,
        vy: -40 - Math.random() * 50,
        xp: Math.ceil(e.xp / gemCount),
        stardust: k === 0 ? e.stardust : 0,
        big: e.isElite || e.isBoss,
      });
    }

    // 精英怪 & Boss 必掉 ✨ 融合核心宝箱！
    if (e.isElite || e.isBoss) {
      this.chests.push({
        x: clamp(e.x, 48, WORLD.W - 48),
        y: clamp(e.y, WORLD.TOP_SAFE + 40, WORLD.DANGER_Y - 60),
        pulse: 0,
      });
    }

    // Boss 击杀特殊处理
    if (e.isBoss) {
      this.bossRef = null;
      this.shake = 16;
      this.haptics.bossKill();
      const bonusDust = Math.round(65 * this.skillMods.stardustMult);
      this.runStardust += bonusDust;
      if (!this.endlessMode && this.wave === WORLD.TOTAL_STAGE_WAVES) {
        // 延迟一点点让爆炸动画播完再弹出通关/无尽选择
        setTimeout(() => {
          if (this.state === 'playing') {
            this.state = 'modal';
            this.cb.onBossVictory(this.getRunSummary(true));
          }
        }, 650);
      } else {
        this.showBanner(`无尽巨像击破! +${bonusDust}✦`, '#ffd84d');
      }
    }
  }

  // ==================== 敌人推进、状态结算与射击 ====================
  updateEnemies(dt) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) {
        this.enemies.splice(i, 1);
        continue;
      }

      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);

      // 状态 DoT 计时器（每 0.45 秒结算一次）
      e.dotTimer += dt;
      if (e.dotTimer >= 0.45) {
        e.dotTimer = 0;
        if (e.burnStacks > 0) {
          this.applyDamage(e, e.burnStacks * (6 + this.wave * 1.1), 'fire', 0);
          e.burnTimer -= 0.45;
          if (e.burnTimer <= 0) e.burnStacks = 0;
        }
        if (!e.dead && e.poisonStacks > 0) {
          this.applyDamage(e, e.poisonStacks * (5 + this.wave * 1.0), 'poison', 0);
        }
        if (!e.dead && e.bleedStacks > 0) {
          const bleedDmg = Math.max(4, e.bleedStacks * (4 + e.maxHp * 0.008));
          this.applyDamage(e, bleedDmg, 'blood', 0);
          e.bleedStacks = Math.max(0, e.bleedStacks - 1);
        }
      }
      if (e.dead) {
        this.enemies.splice(i, 1);
        continue;
      }

      // 冻结 / 减速移动速度
      let spdMult = 1;
      if (e.freezeTimer > 0) {
        e.freezeTimer -= dt;
        spdMult = 0.05;
      } else if (e.chillTimer > 0) {
        e.chillTimer -= dt;
        spdMult = 0.52;
      }

      if (e.isBoss) {
        // Boss 50% 血量进入二阶段狂暴核心
        if (!e.enraged && e.hp <= e.maxHp * 0.5) {
          e.enraged = true;
          e.shootInterval = Math.max(0.95, e.shootInterval * 0.72);
          this.shake = 12;
          this.sound.playBossWarning();
          this.spawnShockwave(e.x, e.y, 165, '#ff2e63', 5);
          this.showBanner('🔥 BOSS 二阶段 · 核心过载狂暴!', '#ff2e63');
          this.spawnReinforcementRow(this.wave, 5);
        }
        // Boss 停留在上方巡航并缓慢施压
        const targetY = Math.min(225, 175 + this.wave * 2);
        if (e.y < targetY) e.y += e.speed * 2.2 * dt * spdMult;
        e.bossPhase += dt * spdMult * (e.enraged ? 1.32 : 1);
        e.x = WORLD.W / 2 + Math.sin(e.bossPhase * 0.85) * (WORLD.W * 0.28);
      } else {
        e.y += e.speed * dt * spdMult;
      }

      // 远程敌人发射可躲避的霓虹弹幕
      if (e.shoots && e.freezeTimer <= 0 && e.y > WORLD.TOP_SAFE + 10) {
        e.shootTimer -= dt;
        if (e.shootTimer <= 0) {
          e.shootTimer = e.shootInterval;
          this.fireEnemyPattern(e);
        }
      }

      // 敌人突破防线或直接撞击玩家
      if (e.y + e.h * 0.5 >= WORLD.DANGER_Y) {
        this.damagePlayer(e.contactDmg);
        if (!e.isBoss) {
          e.dead = true;
          this.spawnParticles(e.x, e.y, '#ff2e63', 10, 160);
          this.enemies.splice(i, 1);
        } else {
          e.y -= 50;
        }
      }
    }
  }

  fireEnemyPattern(e) {
    const baseAngle = Math.atan2(this.player.y - e.y, this.player.x - e.x);
    const dmgScale = this.difficulty.dmgMult;
    if (e.isBoss) {
      // Boss 一阶段 5 弹扇形，二阶段 7 弹宽幅弹幕 + 更高弹速
      const halfSpan = e.enraged ? 3 : 2;
      const step = e.enraged ? 0.19 : 0.22;
      const spd = e.enraged ? 215 : 190;
      for (let k = -halfSpan; k <= halfSpan; k++) {
        const ang = baseAngle + k * step;
        this.enemyBullets.push({
          x: e.x,
          y: e.y + e.h * 0.35,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          radius: 7,
          dmg: Math.round(14 * dmgScale),
          color: e.enraged ? '#ffd84d' : '#ff3568',
        });
      }
    } else if (e.isElite) {
      for (const off of [-0.2, 0, 0.2]) {
        const ang = baseAngle + off;
        this.enemyBullets.push({
          x: e.x,
          y: e.y + e.h * 0.4,
          vx: Math.cos(ang) * 180,
          vy: Math.sin(ang) * 180,
          radius: 6,
          dmg: Math.round(11 * dmgScale),
          color: '#ffd84d',
        });
      }
    } else {
      this.enemyBullets.push({
        x: e.x,
        y: e.y + e.h * 0.4,
        vx: Math.cos(baseAngle) * 172,
        vy: Math.sin(baseAngle) * 172,
        radius: 5.5,
        dmg: Math.round(9 * dmgScale),
        color: '#d978ff',
      });
    }
  }

  updateEnemyBullets(dt) {
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const p = this.enemyBullets[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.x < -20 || p.x > WORLD.W + 20 || p.y < 0 || p.y > WORLD.H + 20) {
        this.enemyBullets.splice(i, 1);
        continue;
      }

      const hitR = p.radius + this.player.radius * 0.72;
      if (distSq(p.x, p.y, this.player.x, this.player.y) <= hitR * hitR) {
        this.damagePlayer(p.dmg);
        this.spawnParticles(p.x, p.y, p.color, 8, 130);
        this.enemyBullets.splice(i, 1);
      }
    }
  }

  damagePlayer(dmg) {
    if (this.player.invuln > 0 || this.state !== 'playing') return;
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.invuln = 0.65;
    this.shake = Math.max(this.shake, 11);
    this.sound.playHurt();
    this.haptics.hurt();
    this.addFloatingText(this.player.x, this.player.y - 24, `-${dmg}`, 'blood');
    this.emitHud();

    if (this.player.hp <= 0) {
      this.finishRun(false);
    }
  }

  healPlayer(amount) {
    if (this.player.hp >= this.player.maxHp) return;
    const prev = this.player.hp;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + amount);
    const healed = Math.round(this.player.hp - prev);
    if (healed > 0) {
      this.addFloatingText(this.player.x, this.player.y - 24, `+${healed}`, 'heal');
    }
  }

  // ==================== 经验宝石 & 融合核心宝箱拾取 ====================
  updateGemsAndChests(dt) {
    const magnetRad =
      (115 + this.getPassiveLv('mega_magnet') * 55) * this.skillMods.magnetMult;

    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      g.vx *= Math.pow(0.08, dt);
      g.vy = Math.min(95, g.vy + 140 * dt);
      g.x = clamp(g.x + g.vx * dt, 18, WORLD.W - 18);
      g.y += g.vy * dt;

      const d2 = distSq(g.x, g.y, this.player.x, this.player.y);
      if (d2 <= magnetRad * magnetRad || g.y > WORLD.DANGER_Y - 10) {
        const d = Math.sqrt(d2) || 1;
        const pull = 460;
        g.x += ((this.player.x - g.x) / d) * pull * dt;
        g.y += ((this.player.y - g.y) / d) * pull * dt;
      }

      if (d2 <= 24 * 24) {
        this.sound.playGem();
        this.gainXp(g.xp);
        if (g.stardust > 0) {
          const dustGain = Math.max(
            1,
            Math.round(
              g.stardust *
                this.skillMods.stardustMult *
                this.difficulty.stardustMult *
                (this.endlessMode ? 1.5 : 1)
            )
          );
          this.runStardust += dustGain;
        }
        if (this.getPassiveLv('mega_magnet') > 0 && Math.random() < 0.16) {
          this.healPlayer(1);
        }
        this.gems.splice(i, 1);
      } else if (g.y > WORLD.H + 20) {
        this.gems.splice(i, 1);
      }
    }

    for (let i = this.chests.length - 1; i >= 0; i--) {
      const c = this.chests[i];
      c.pulse += dt * 4;
      c.y = Math.min(WORLD.PLAYER_MAX_Y - 30, c.y + 38 * dt);

      const d2 = distSq(c.x, c.y, this.player.x, this.player.y);
      if (d2 <= (magnetRad * 0.85) ** 2) {
        const d = Math.sqrt(d2) || 1;
        c.x += ((this.player.x - c.x) / d) * 260 * dt;
        c.y += ((this.player.y - c.y) / d) * 260 * dt;
      }

      if (d2 <= 32 * 32) {
        this.chests.splice(i, 1);
        this.openFusionModal();
        break;
      }
    }
  }

  gainXp(amount) {
    this.xp += amount;
    if (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level += 1;
      // 适配 4 分钟高密度刷怪的升级曲线：前 60 秒快速成型，中后期稳定成长
      this.xpNext = Math.round(55 + this.level * 36 + Math.pow(this.level, 1.48) * 14);
      this.openLevelUpModal();
    }
  }

  // ==================== 4 分钟时间驱动波次 + 持续压阵补怪 ====================
  updateWaveProgression(dt) {
    this.waveTimer += dt;

    // Boss 战期间：周期性召唤厚实砖块护卫墙，让弹珠在 Boss、砖墙与墙壁之间疯狂弹射！
    if (this.bossRef && !this.bossRef.dead) {
      this.bossSummonTimer += dt;
      const summonGap = (this.bossRef.enraged ? 4.2 : 5.6) / this.difficulty.spawnRateMult;
      if (this.bossSummonTimer >= summonGap && this.enemies.length < 22) {
        this.bossSummonTimer = 0;
        this.spawnReinforcementRow(this.wave, this.bossRef.enraged ? 6 : 5);
      }
      return;
    }

    // 持续补怪核心：即使 Build 成型秒清一波，0.55 秒内立即补入新砖墙，绝不空场！
    this.reinforceTimer += dt;
    const baseInterval = Math.max(2.0, 4.7 - this.wave * 0.22) / this.difficulty.spawnRateMult;
    const minAlive = Math.min(
      22,
      Math.round((6 + this.wave * 1.35) * Math.min(1.4, this.difficulty.spawnRateMult))
    );

    const needEmergencyRefill = this.enemies.length < minAlive && this.reinforceTimer >= 0.55;
    const periodicRefill = this.reinforceTimer >= baseInterval && this.enemies.length < MAX_ENEMIES;

    if (needEmergencyRefill || periodicRefill) {
      this.reinforceTimer = 0;
      const rowCols = this.wave <= 2 ? 6 : 7;
      this.spawnReinforcementRow(this.wave, rowCols);
    }

    // 固定 20 秒一波（前 11 波 = 220 秒 = 3 分 40 秒，第 12 波 Boss 战约 25~40 秒 => 稳定 ~4 分钟一局！）
    const waveDuration = 20;
    if (this.waveTimer >= waveDuration) {
      if (!this.endlessMode && this.wave >= WORLD.TOTAL_STAGE_WAVES) {
        return;
      }
      this.wave += 1;
      this.waveTimer = 0;
      this.reinforceTimer = 0;
      this.spawnWave(this.wave);
    }
  }

  spawnReinforcementRow(w, cols = 7) {
    if (this.enemies.length >= MAX_ENEMIES) return;
    const marginX = 36;
    const stepX = (WORLD.W - marginX * 2) / (cols - 1);
    // 刻意留出 1 个狭窄缺口当弹珠钻入后排的“弹球通道”！
    const gapCol = Math.floor(Math.random() * cols);

    for (let c = 0; c < cols; c++) {
      if (this.enemies.length >= MAX_ENEMIES) break;
      if (c === gapCol && cols >= 6) continue;
      if (Math.random() < 0.08) continue;
      const x = marginX + c * stepX + (Math.random() - 0.5) * 6;
      const y = WORLD.TOP_SAFE + 18 + (Math.random() - 0.5) * 8;
      const type = this.pickEnemyTypeForWave(w, 0);
      this.spawnEnemy(type, x, y, w);
    }
  }

  spawnWave(w) {
    // 第 12 波为关底 Boss，无尽模式每 5 波再刷强化巨像
    const isBossWave =
      (!this.endlessMode && w === WORLD.TOTAL_STAGE_WAVES) ||
      (this.endlessMode && w % 5 === 0);

    if (isBossWave) {
      this.sound.playBossWarning();
      this.showBanner(`⚠️ BOSS · 深渊巨像降临!`, '#ff3568');
      this.bossSummonTimer = 0;
      this.bossRef = this.spawnEnemy('boss', WORLD.W / 2, WORLD.TOP_SAFE + 32, w);
      // 召唤护卫砖墙形成极佳弹射夹层
      this.spawnEnemy('titan', 68, WORLD.TOP_SAFE + 74, w);
      this.spawnEnemy('titan', WORLD.W - 68, WORLD.TOP_SAFE + 74, w);
      this.spawnEnemy('armored', 148, WORLD.TOP_SAFE + 114, w);
      this.spawnEnemy('armored', WORLD.W - 148, WORLD.TOP_SAFE + 114, w);
      return;
    }

    // 第 4 / 7 / 10 波刷精英（约 1:00 / 2:00 / 3:00 各拿 1 颗融合核心，中后期尽情爽打！）
    const isEliteWave = w === 4 || w === 7 || w === 10 || (this.endlessMode && w % 2 === 0);
    if (isEliteWave) {
      this.showBanner(`WAVE ${w} · 精英压阵（必掉融合核心）`, '#ffd84d');
      this.spawnEnemy('elite', WORLD.W / 2, WORLD.TOP_SAFE + 36, w);
      if (w >= 7) {
        this.spawnEnemy('titan', 76, WORLD.TOP_SAFE + 42, w);
        this.spawnEnemy('titan', WORLD.W - 76, WORLD.TOP_SAFE + 42, w);
      }
    } else {
      this.showBanner(`WAVE ${w}${this.endlessMode ? ' · 无尽深渊' : ` / ${WORLD.TOTAL_STAGE_WAVES}`}`, '#38f3ff');
    }

    // 7 列高密度砖块阵型，只留狭窄弹珠通道让球钻到顶墙狂弹
    const cols = w <= 2 ? 6 : 7;
    const rows = w <= 2 ? 3 : w <= 6 ? 3 : 4;
    const marginX = 36;
    const stepX = (WORLD.W - marginX * 2) / (cols - 1);

    for (let r = 0; r < rows; r++) {
      const gapCol = (r * 2 + Math.floor(Math.random() * 2)) % cols;
      for (let c = 0; c < cols; c++) {
        if (this.enemies.length >= MAX_ENEMIES) break;
        if (c === gapCol) continue;
        if (Math.random() < 0.08) continue;
        const x = marginX + c * stepX + (Math.random() - 0.5) * 6;
        const y = WORLD.TOP_SAFE + 22 + r * 44 + (isEliteWave ? 52 : 0);
        const type = this.pickEnemyTypeForWave(w, r);
        this.spawnEnemy(type, x, y, w);
      }
    }
  }

  pickEnemyTypeForWave(w, row) {
    const roll = Math.random();
    if (w === 1) return roll < 0.16 ? 'armored' : 'grunt';
    if (w === 2) return roll < 0.24 ? 'splitter' : roll < 0.42 ? 'armored' : 'grunt';
    if (w === 3) return roll < 0.3 ? 'armored' : roll < 0.55 ? 'splitter' : 'grunt';
    if (w >= 6 && roll < 0.18 + Math.min(0.14, (w - 6) * 0.025)) return 'titan';
    if (row === 0 && roll < 0.34) return 'shooter';
    if (roll < 0.34) return 'armored';
    if (roll < 0.58) return 'splitter';
    if (roll < 0.74 && w >= 4) return 'shooter';
    return 'grunt';
  }

  spawnEnemy(typeKey, x, y, wave) {
    const def = ENEMY_TYPES[typeKey];
    const diff = this.difficulty;
    let maxHp;

    if (def.isBoss) {
      // Boss 独立高血量曲线：确保 3:40 登场后带来约 25~45 秒高潮决战（高危/炼狱成倍提升！）
      const bossMult = this.endlessMode
        ? 7.5 * Math.pow(1.32, wave - WORLD.TOTAL_STAGE_WAVES)
        : 7.0;
      maxHp = Math.round(def.baseHp * bossMult * diff.hpMult);
    } else {
      const waveScale = this.endlessMode
        ? (1 + (WORLD.TOTAL_STAGE_WAVES - 1) * 0.52) *
          Math.pow(1.22, WORLD.TOTAL_STAGE_WAVES - 3) *
          Math.pow(1.28, wave - WORLD.TOTAL_STAGE_WAVES)
        : (1 + (wave - 1) * 0.52) * Math.pow(1.22, Math.max(0, wave - 3));
      maxHp = Math.round(def.baseHp * waveScale * diff.hpMult);
    }

    const enemy = {
      uid: nextUid++,
      type: typeKey,
      name: def.name,
      x,
      y,
      w: def.w,
      h: def.h,
      hp: maxHp,
      maxHp,
      speed: def.speed * (1 + Math.min(0.55, wave * 0.02)) * diff.speedMult,
      color: def.color,
      accent: def.accent,
      xp: def.xp,
      stardust: def.stardust,
      contactDmg: Math.round(def.contactDmg * diff.dmgMult),
      shoots: !!def.shoots,
      shootInterval: (def.shootInterval || 3) / Math.sqrt(diff.speedMult),
      shootTimer: 1.1 + Math.random() * 1.4,
      splits: !!def.splits,
      isTitan: !!def.isTitan,
      isElite: !!def.isElite,
      isBoss: !!def.isBoss,
      enraged: false,
      bossPhase: 0,
      hitFlash: 0,
      burnStacks: 0,
      burnTimer: 0,
      poisonStacks: 0,
      bleedStacks: 0,
      chillTimer: 0,
      freezeTimer: 0,
      dotTimer: 0,
      dead: false,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  // ==================== 升级三选一 & 融合熔炉 ====================
  openLevelUpModal() {
    this.state = 'modal';
    this.sound.playLevelUp();
    this.emitHud();
    this.cb.onLevelUp(this.generateUpgradeChoices(), this.rerollsLeft);
  }

  rerollChoices() {
    if (this.rerollsLeft <= 0) return null;
    this.rerollsLeft -= 1;
    this.sound.playUiClick();
    return { choices: this.generateUpgradeChoices(), rerollsLeft: this.rerollsLeft };
  }

  generateUpgradeChoices() {
    const pool = [];
    const maxSlots = this.getMaxOrbSlots();
    const hasEmptyOrbSlot = this.orbs.length < maxSlots;

    // 1. 已有基础球升级（Lv < 3）
    for (const slot of this.orbs) {
      if (!slot.isFused && slot.level < 3) {
        const def = BASE_ORBS[slot.id];
        pool.push({
          kind: 'upgrade_orb',
          id: slot.id,
          icon: def.icon,
          name: `${def.name} Lv.${slot.level + 1}`,
          tag: '弹珠升级',
          tagClass: 'upgrade',
          desc: `${def.lvlBonus}（伤害 +42%，最大弹射 +1）`,
          synergyHint: slot.level + 1 >= 2 ? '✨ 达到 Lv.2 即可参与传说融合进化！' : '',
          weight: 2.2,
        });
      }
    }

    // 2. 新基础球（若还有空槽）
    if (hasEmptyOrbSlot) {
      for (const orbId of BASE_ORB_IDS) {
        if (this.orbs.some(o => !o.isFused && o.id === orbId)) continue;
        const def = BASE_ORBS[orbId];
        // 检查是否能和当前已有球组成专属传说配方
        let synergyName = '';
        for (const owned of this.orbs) {
          if (owned.isFused) continue;
          const recipe = FUSION_MAP[getFusionKey(owned.id, orbId)];
          if (recipe) {
            synergyName = `可与【${owned.name}】融合 → ${recipe.icon}${recipe.name}`;
            break;
          }
        }
        pool.push({
          kind: 'new_orb',
          id: orbId,
          icon: def.icon,
          name: def.name,
          tag: '新弹珠',
          tagClass: '',
          desc: def.desc,
          synergyHint: synergyName,
          weight: synergyName ? 1.8 : 1.3,
        });
      }
    }

    // 3. 被动强化词条
    for (const p of PASSIVES) {
      const lv = this.getPassiveLv(p.id);
      if (lv >= p.maxLv) continue;
      pool.push({
        kind: 'passive',
        id: p.id,
        icon: p.icon,
        name: `${p.name} Lv.${lv + 1}`,
        tag: '被动强化',
        tagClass: 'passive',
        desc: p.desc,
        synergyHint: '',
        weight: 1.25,
      });
    }

    // 兜底奖励（全满级时）
    if (pool.length < 3) {
      pool.push(
        {
          kind: 'bonus_heal',
          id: 'heal',
          icon: '💚',
          name: '纳米急救包',
          tag: '补给',
          tagClass: 'upgrade',
          desc: '立即回复 45% 最大生命值，并提升全局伤害 +12%',
          synergyHint: '',
          weight: 1,
        },
        {
          kind: 'bonus_dust',
          id: 'dust',
          icon: '✦',
          name: '高纯星尘簇',
          tag: '资源',
          tagClass: 'passive',
          desc: '立即获得 35 星尘，且所有弹珠伤害 +10%',
          synergyHint: '',
          weight: 1,
        }
      );
    }

    // 加权不重复抽取 3 个
    const picked = [];
    const copy = [...pool];
    while (picked.length < 3 && copy.length > 0) {
      const totalW = copy.reduce((s, x) => s + x.weight, 0);
      let r = Math.random() * totalW;
      let idx = 0;
      for (let i = 0; i < copy.length; i++) {
        r -= copy[i].weight;
        if (r <= 0) {
          idx = i;
          break;
        }
      }
      picked.push(copy.splice(idx, 1)[0]);
    }
    return picked;
  }

  applyUpgradeChoice(choice) {
    if (choice.kind === 'new_orb' || choice.kind === 'upgrade_orb') {
      this.addBaseOrb(choice.id);
    } else if (choice.kind === 'passive') {
      this.addPassive(choice.id);
    } else if (choice.kind === 'bonus_heal') {
      this.healPlayer(Math.round(this.player.maxHp * 0.45));
      this.skillMods.damageMult += 0.12;
    } else if (choice.kind === 'bonus_dust') {
      this.runStardust += 35;
      this.skillMods.damageMult += 0.1;
    }
    this.sound.playUiClick();
    this.state = 'playing';
    this.emitHud();
  }

  // ==================== 弹珠融合进化核心逻辑 ====================
  getAvailableFusions() {
    // 任意两颗未融合的基础球，只要满足：两颗均 Lv.2+，或其中一颗 Lv.3 均可融合！
    const baseSlots = this.orbs.filter(o => !o.isFused);
    const pairs = [];
    for (let i = 0; i < baseSlots.length; i++) {
      for (let j = i + 1; j < baseSlots.length; j++) {
        const a = baseSlots[i];
        const b = baseSlots[j];
        const eligible = (a.level >= 2 && b.level >= 2) || a.level >= 3 || b.level >= 3;
        if (!eligible) continue;

        const key = getFusionKey(a.id, b.id);
        const named = FUSION_MAP[key];
        if (named) {
          pairs.push({
            slotA: a,
            slotB: b,
            isNamed: true,
            recipe: named,
          });
        } else {
          // 通用双词条混搭融合（永不卡死！）
          pairs.push({
            slotA: a,
            slotB: b,
            isNamed: false,
            recipe: {
              id: `hybrid_${key}`,
              name: `${a.name.slice(0, 2)}${b.name}`,
              icon: '🌌',
              color: a.color,
              secondaryColor: b.color,
              dmgType: 'rainbow',
              damageMult: 1.65,
              speed: Math.max(a.speed, b.speed) * 1.06,
              radius: 10.5,
              maxBounces: Math.max(a.maxBounces, b.maxBounces) + 2,
              cooldown: Math.min(a.cooldown, b.cooldown) * 0.94,
              desc: `同时继承【${a.name}】与【${b.name}】双元素机制，基础伤害提升 165% 并腾出 1 个球槽！`,
              effects: [a.id, b.id],
            },
          });
        }
      }
    }
    // 专属传说配方排在最前面
    pairs.sort((p1, p2) => (p2.isNamed ? 1 : 0) - (p1.isNamed ? 1 : 0));
    return pairs.slice(0, 4);
  }

  openFusionModal() {
    this.state = 'modal';
    this.sound.playLevelUp();
    const pairs = this.getAvailableFusions();
    this.cb.onFusion(pairs);
  }

  executeFusion(pairOption) {
    const { slotA, slotB, recipe, isNamed } = pairOption;
    this.orbs = this.orbs.filter(o => o.uid !== slotA.uid && o.uid !== slotB.uid);

    const avgBase = (slotA.baseDamage + slotB.baseDamage) * 0.5;
    const fusedSlot = {
      uid: nextUid++,
      id: recipe.id,
      name: recipe.name,
      icon: recipe.icon,
      color: recipe.color,
      secondaryColor: recipe.secondaryColor,
      dmgType: recipe.dmgType,
      level: 3,
      isFused: true,
      effects: [...recipe.effects],
      baseDamage: Math.round(avgBase * recipe.damageMult * 1.35),
      speed: recipe.speed,
      radius: recipe.radius,
      maxBounces: recipe.maxBounces + 4,
      cooldown: recipe.cooldown,
      timer: 0.08,
    };

    this.orbs.unshift(fusedSlot);
    this.fusionsDone += 1;
    if (isNamed) {
      this.store.discoverFusion(recipe.id);
    }

    this.sound.playFusion();
    this.haptics.fusion();
    this.shake = 12;
    this.spawnShockwave(this.player.x, this.player.y, 170, '#ffd84d', 5);
    this.showBanner(`✨ 传说进化：${recipe.icon} ${recipe.name}!`, '#ffd84d');
    this.state = 'playing';
    this.emitHud();
  }

  claimFusionFallbackReward() {
    // 暂无可融合弹珠时，直接免费把最多 2 颗基础球各升 1 级 + 送星尘，绝不白拿宝箱！
    let upgraded = 0;
    for (const o of this.orbs) {
      if (!o.isFused && o.level < 3 && upgraded < 2) {
        o.level += 1;
        upgraded += 1;
      }
    }
    this.runStardust += 25;
    this.healPlayer(25);
    this.sound.playFusion();
    this.showBanner(upgraded > 0 ? '融合能量灌注：弹珠免费升级 +25✦!' : '融合宝箱：+25✦ 生命回复!', '#ffd84d');
    this.state = 'playing';
    this.emitHud();
  }

  enterEndlessMode() {
    this.endlessMode = true;
    this.wave += 1;
    this.waveTimer = 0;
    this.reinforceTimer = 0;
    this.healPlayer(Math.round(this.player.maxHp * 0.5));
    this.spawnWave(this.wave);
    this.state = 'playing';
    this.showBanner('♾️ 无尽深渊开启 · 星尘收益 +50%!', '#ffd84d');
    this.emitHud();
  }

  finishRun(victory = false) {
    this.state = 'gameover';
    const summary = this.getRunSummary(victory);
    this.store.recordRun({
      stardustEarned: summary.stardustEarned,
      wave: summary.wave,
      bestHit: summary.bestSingleHit,
    });
    this.cb.onGameOver(summary);
  }

  getRunSummary(victory) {
    const waveBonus = Math.round(
      this.wave * 6 * this.skillMods.stardustMult * this.difficulty.stardustMult
    );
    const victoryBonus = victory ? Math.round(45 * this.difficulty.stardustMult) : 0;
    const totalDust = this.runStardust + waveBonus + victoryBonus;
    return {
      victory,
      endless: this.endlessMode,
      difficultyName: this.difficulty.name,
      wave: this.wave,
      time: this.time,
      totalKills: this.totalKills,
      totalDamage: this.totalDamage,
      bestSingleHit: this.bestSingleHit,
      maxBounceCombo: this.maxBounceCombo,
      fusionsDone: this.fusionsDone,
      stardustEarned: totalDust,
      orbs: this.orbs.map(o => ({ icon: o.icon, name: o.name, level: o.level, isFused: o.isFused })),
    };
  }

  // ==================== 特效粒子与飘字管理 ====================
  spawnParticles(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2 + Math.random() * 3.2,
        color,
        life: 0.25 + Math.random() * 0.28,
        maxLife: 0.53,
      });
    }
  }

  spawnShockwave(x, y, maxRadius, color, lineWidth = 3) {
    this.shockwaves.push({
      x,
      y,
      radius: 8,
      maxRadius,
      color,
      lineWidth,
      life: 0.26,
      maxLife: 0.26,
    });
  }

  addFloatingText(x, y, text, tier = 'normal') {
    if (this.floatingTexts.length >= MAX_FLOAT_TEXTS) this.floatingTexts.shift();
    const isBig = tier === 'rainbow' || tier === 'crit';
    this.floatingTexts.push({
      x: clamp(x, 26, WORLD.W - 26),
      y,
      vy: isBig ? -68 : -46,
      vx: (Math.random() - 0.5) * (isBig ? 28 : 16),
      text,
      tier,
      life: tier === 'rainbow' ? 0.95 : tier === 'crit' ? 0.78 : 0.62,
      maxLife: tier === 'rainbow' ? 0.95 : tier === 'crit' ? 0.78 : 0.62,
      hueOffset: Math.random() * 360,
    });
  }

  updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.18, dt);
      p.vy *= Math.pow(0.18, dt);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - s.life / s.maxLife;
      s.radius = s.maxRadius * (0.15 + 0.85 * Math.sqrt(prog));
    }

    for (let i = this.lightningArcs.length - 1; i >= 0; i--) {
      this.lightningArcs[i].life -= dt;
      if (this.lightningArcs[i].life <= 0) this.lightningArcs.splice(i, 1);
    }

    for (let i = this.laserBeams.length - 1; i >= 0; i--) {
      this.laserBeams[i].life -= dt;
      if (this.laserBeams[i].life <= 0) this.laserBeams.splice(i, 1);
    }

    for (let i = this.wallFlashes.length - 1; i >= 0; i--) {
      this.wallFlashes[i].life -= dt;
      if (this.wallFlashes[i].life <= 0) this.wallFlashes.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.x += ft.vx * dt;
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.28, dt);
    }
  }

  emitHud() {
    this.cb.onHudUpdate({
      hp: Math.ceil(this.player.hp),
      maxHp: this.player.maxHp,
      xp: this.xp,
      xpNext: this.xpNext,
      level: this.level,
      wave: this.wave,
      endlessMode: this.endlessMode,
      difficulty: this.difficulty,
      time: this.time,
      orbs: this.orbs,
      maxSlots: this.getMaxOrbSlots(),
      combo: this.displayBounceCombo,
      stardust: this.runStardust,
      boss: this.bossRef && !this.bossRef.dead ? this.bossRef : null,
      showHint: this.hintTimer > 0,
    });
  }
}
