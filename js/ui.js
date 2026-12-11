import {
  HEROES,
  DIFFICULTIES,
  BASE_ORBS,
  FUSION_RECIPES,
  SKILL_TREE,
  SKILL_MAP,
  PASSIVES,
  WORLD,
  getSkillCost,
} from './config.js';

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatNum(n) {
  if (n >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
  if (n >= 10000) return `${(n / 1000).toFixed(1)}K`;
  return `${Math.floor(n)}`;
}

export class GameUI {
  constructor({ store, sound, haptics, actions }) {
    this.store = store;
    this.sound = sound;
    this.haptics = haptics;
    this.actions = actions;
    this.selectedSkillId = SKILL_TREE[0].id;

    this.el = {
      battleHud: document.getElementById('battle-hud'),
      hpFill: document.getElementById('hp-bar-fill'),
      hpText: document.getElementById('hp-bar-text'),
      xpFill: document.getElementById('xp-bar-fill'),
      xpBadge: document.getElementById('xp-level-badge'),
      waveLabel: document.getElementById('wave-label'),
      timerLabel: document.getElementById('timer-label'),
      bossBox: document.getElementById('boss-bar-container'),
      bossName: document.getElementById('boss-name-label'),
      bossHp: document.getElementById('boss-hp-label'),
      bossFill: document.getElementById('boss-bar-fill'),
      orbSlotsBar: document.getElementById('orb-slots-bar'),
      comboBadge: document.getElementById('combo-badge'),
      comboCount: document.getElementById('combo-count'),
      runStardust: document.getElementById('run-stardust-num'),
      touchHint: document.getElementById('touch-hint'),

      screenHome: document.getElementById('screen-home'),
      homeStardust: document.getElementById('home-stardust-count'),
      heroCards: document.getElementById('hero-cards'),
      diffPills: document.getElementById('difficulty-pills'),
      diffDesc: document.getElementById('difficulty-desc'),
      recWave: document.getElementById('rec-best-wave'),
      recHit: document.getElementById('rec-best-hit'),
      recCodex: document.getElementById('rec-codex'),
      skillDot: document.getElementById('skill-upgrade-dot'),

      screenSkills: document.getElementById('screen-skills'),
      skillsStardust: document.getElementById('skills-stardust-count'),
      skillGrid: document.getElementById('skill-tree-grid'),
      skillLines: document.getElementById('skill-tree-lines'),
      sdName: document.getElementById('sd-name'),
      sdLevel: document.getElementById('sd-level'),
      sdDesc: document.getElementById('sd-desc'),
      btnBuySkill: document.getElementById('btn-buy-skill'),

      screenCodex: document.getElementById('screen-codex'),
      codexProgress: document.getElementById('codex-progress-pill'),
      codexList: document.getElementById('codex-list'),

      modalLevelUp: document.getElementById('modal-levelup'),
      levelupChoices: document.getElementById('levelup-choices'),
      btnReroll: document.getElementById('btn-reroll-choices'),
      rerollLeft: document.getElementById('reroll-left'),

      modalFusion: document.getElementById('modal-fusion'),
      fusionSubtitle: document.getElementById('fusion-subtitle'),
      fusionOptions: document.getElementById('fusion-options'),
      btnFusionSkip: document.getElementById('btn-fusion-skip'),

      modalPause: document.getElementById('modal-pause'),
      pauseLoadout: document.getElementById('pause-loadout-summary'),

      modalVictory: document.getElementById('modal-victory'),
      victoryStats: document.getElementById('victory-stats'),

      modalGameOver: document.getElementById('modal-gameover'),
      goBadge: document.getElementById('gameover-badge'),
      goTitle: document.getElementById('gameover-title'),
      goDust: document.getElementById('go-stardust-earned'),
      goStats: document.getElementById('gameover-stats'),
      goBuild: document.getElementById('gameover-build'),

      btnToggleSfx: document.getElementById('btn-toggle-sfx'),
      btnToggleVib: document.getElementById('btn-toggle-vib'),
      btnAimToggle: document.getElementById('btn-aim-toggle'),
      btnPauseSfx: document.getElementById('btn-pause-sfx'),
      btnPauseVib: document.getElementById('btn-pause-vib'),
      btnPauseAim: document.getElementById('btn-pause-aim'),
    };

    this.bindEvents();
    this.syncSettingButtons();
    this.renderHome();
  }

  bindEvents() {
    document.getElementById('btn-start-run').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiClick();
      this.actions.startRun(this.store.data.selectedHero);
    });

    document.getElementById('btn-open-skills').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiClick();
      this.showScreen('skills');
    });

    document.getElementById('btn-close-skills').addEventListener('click', () => {
      this.sound.playUiClick();
      this.showScreen('home');
    });

    document.getElementById('btn-respec-skills').addEventListener('click', () => {
      const refunded = this.store.respecSkills();
      if (refunded > 0) {
        this.sound.playLevelUp();
        this.renderSkillTree();
      }
    });

    this.el.btnBuySkill.addEventListener('click', () => {
      if (this.store.buySkill(this.selectedSkillId)) {
        this.sound.playLevelUp();
        this.haptics.tick();
        this.renderSkillTree();
      }
    });

    document.getElementById('btn-open-codex').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiClick();
      this.showScreen('codex');
    });

    document.getElementById('btn-close-codex').addEventListener('click', () => {
      this.sound.playUiClick();
      this.showScreen('home');
    });

    // 音效/振动/瞄准开关
    const toggleSfx = () => {
      this.sound.unlock();
      this.store.data.settings.sfx = !this.store.data.settings.sfx;
      this.sound.setEnabled(this.store.data.settings.sfx);
      this.store.save();
      this.sound.playUiClick();
      this.syncSettingButtons();
    };
    const toggleVib = () => {
      this.store.data.settings.vibration = !this.store.data.settings.vibration;
      this.haptics.setEnabled(this.store.data.settings.vibration);
      this.store.save();
      this.haptics.tick();
      this.syncSettingButtons();
    };
    const toggleAim = () => {
      this.store.data.settings.smartAim = !this.store.data.settings.smartAim;
      this.store.save();
      this.sound.playUiClick();
      this.syncSettingButtons();
    };

    this.el.btnToggleSfx.addEventListener('click', toggleSfx);
    this.el.btnPauseSfx.addEventListener('click', toggleSfx);
    this.el.btnToggleVib.addEventListener('click', toggleVib);
    this.el.btnPauseVib.addEventListener('click', toggleVib);
    this.el.btnAimToggle.addEventListener('click', toggleAim);
    this.el.btnPauseAim.addEventListener('click', toggleAim);

    // 战斗 HUD 控制
    document.getElementById('btn-pause').addEventListener('click', () => {
      this.actions.togglePause();
    });

    document.getElementById('btn-resume').addEventListener('click', () => {
      this.sound.playUiClick();
      this.actions.resume();
    });

    document.getElementById('btn-abort-run').addEventListener('click', () => {
      this.sound.playUiClick();
      this.hideAllModals();
      this.actions.abortRun();
    });

    // 升级重随
    this.el.btnReroll.addEventListener('click', () => {
      const res = this.actions.rerollChoices();
      if (res) this.showLevelUpModal(res.choices, res.rerollsLeft);
    });

    // 融合兜底领取
    this.el.btnFusionSkip.addEventListener('click', () => {
      this.hideAllModals();
      this.actions.claimFusionFallback();
    });

    // 通关 / 无尽模式选择
    document.getElementById('btn-enter-endless').addEventListener('click', () => {
      this.sound.playFusion();
      this.hideAllModals();
      this.actions.enterEndless();
    });

    document.getElementById('btn-victory-cashout').addEventListener('click', () => {
      this.sound.playUiClick();
      this.hideAllModals();
      this.actions.cashOutVictory();
    });

    // 结算界面按钮
    document.getElementById('btn-retry-run').addEventListener('click', () => {
      this.sound.playUiClick();
      this.hideAllModals();
      this.actions.startRun(this.store.data.selectedHero);
    });

    document.getElementById('btn-go-skills').addEventListener('click', () => {
      this.sound.playUiClick();
      this.hideAllModals();
      this.showScreen('skills');
    });

    document.getElementById('btn-go-home').addEventListener('click', () => {
      this.sound.playUiClick();
      this.hideAllModals();
      this.showScreen('home');
    });
  }

  syncSettingButtons() {
    const s = this.store.data.settings;
    this.sound.setEnabled(s.sfx);
    this.haptics.setEnabled(s.vibration);

    this.el.btnToggleSfx.textContent = s.sfx ? '🔊 音效' : '🔇 静音';
    this.el.btnToggleSfx.classList.toggle('off', !s.sfx);
    this.el.btnPauseSfx.textContent = s.sfx ? '🔊 音效：开' : '🔇 音效：关';
    this.el.btnPauseSfx.classList.toggle('off', !s.sfx);

    this.el.btnToggleVib.textContent = s.vibration ? '📳 振动' : '📴 关振';
    this.el.btnToggleVib.classList.toggle('off', !s.vibration);
    this.el.btnPauseVib.textContent = s.vibration ? '📳 振动：开' : '📴 振动：关';
    this.el.btnPauseVib.classList.toggle('off', !s.vibration);

    this.el.btnAimToggle.classList.toggle('active', s.smartAim);
    this.el.btnAimToggle.textContent = s.smartAim ? '🎯' : '🌊';
    this.el.btnAimToggle.title = s.smartAim ? '当前：智能自瞄（点击切换扫射）' : '当前：自由扫射（点击切换自瞄）';
    this.el.btnPauseAim.textContent = s.smartAim ? '🎯 智能自瞄' : '🌊 自由扫射';
  }

  showScreen(name) {
    this.el.screenHome.classList.toggle('hidden', name !== 'home');
    this.el.screenSkills.classList.toggle('hidden', name !== 'skills');
    this.el.screenCodex.classList.toggle('hidden', name !== 'codex');
    this.el.battleHud.classList.toggle('hidden', name !== 'battle');
    if (name !== 'battle') this.el.touchHint.classList.add('hidden');

    if (name === 'home') this.renderHome();
    if (name === 'skills') {
      this.renderSkillTree();
      requestAnimationFrame(() => this.drawSkillTreeLines());
    }
    if (name === 'codex') this.renderCodex();
  }

  hideAllModals() {
    this.el.modalLevelUp.classList.add('hidden');
    this.el.modalFusion.classList.add('hidden');
    this.el.modalPause.classList.add('hidden');
    this.el.modalVictory.classList.add('hidden');
    this.el.modalGameOver.classList.add('hidden');
  }

  // ==================== 主菜单渲染 ====================
  renderHome() {
    const d = this.store.data;
    this.el.homeStardust.textContent = formatNum(d.stardust);
    this.el.recWave.textContent = d.bestWave > 0 ? `W.${d.bestWave}` : '--';
    this.el.recHit.textContent = d.bestSingleHit > 0 ? formatNum(d.bestSingleHit) : '--';
    this.el.recCodex.textContent = `${d.discoveredFusions.length} / ${FUSION_RECIPES.length}`;
    this.el.skillDot.classList.toggle('hidden', !this.store.canAffordAnySkill());

    this.el.heroCards.innerHTML = '';
    for (const h of HEROES) {
      const unlocked = d.unlockedHeroes.includes(h.id);
      const selected = d.selectedHero === h.id;
      const orbDef = BASE_ORBS[h.startOrb];

      const card = document.createElement('div');
      card.className = `hero-card${selected ? ' selected' : ''}${unlocked ? '' : ' locked'}`;
      card.style.setProperty('--hero-color', h.color);
      card.innerHTML = `
        <div class="hero-avatar">${h.icon}</div>
        <div class="hero-card-name">${h.name}</div>
        <div class="hero-card-orb">${orbDef.icon} ${orbDef.name}</div>
        <div class="hero-card-perk">${h.perk}</div>
        ${unlocked ? '' : `<span class="hero-unlock-tag">✦ ${h.unlockCost} 解锁</span>`}
      `;
      card.addEventListener('click', () => {
        this.sound.unlock();
        if (unlocked) {
          this.store.selectHero(h.id);
          this.sound.playUiClick();
          this.renderHome();
        } else if (this.store.unlockHero(h.id)) {
          this.sound.playFusion();
          this.renderHome();
        } else {
          this.sound.playHurt();
        }
      });
      this.el.heroCards.appendChild(card);
    }

    // 渲染深渊难度切换条
    const activeDiffId = d.selectedDifficulty || 'normal';
    const activeDiff = DIFFICULTIES.find(x => x.id === activeDiffId) || DIFFICULTIES[0];
    this.el.diffDesc.textContent = activeDiff.desc;
    this.el.diffPills.innerHTML = '';
    for (const diff of DIFFICULTIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `diff-pill${diff.id === activeDiff.id ? ' selected' : ''}`;
      btn.style.setProperty('--diff-color', diff.color);
      btn.innerHTML = `<span>${diff.name}</span><small>${diff.badge}</small>`;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playUiClick();
        this.store.selectDifficulty(diff.id);
        this.renderHome();
      });
      this.el.diffPills.appendChild(btn);
    }
  }

  // ==================== 星穹技能树渲染 ====================
  renderSkillTree() {
    this.el.skillsStardust.textContent = formatNum(this.store.data.stardust);
    this.el.skillGrid.innerHTML = '';

    for (const sk of SKILL_TREE) {
      const lv = this.store.getSkillLv(sk.id);
      const unlocked = this.store.isSkillUnlocked(sk);
      const maxed = lv >= sk.maxLv;

      const node = document.createElement('button');
      node.type = 'button';
      node.dataset.skillId = sk.id;
      node.style.gridColumn = String(sk.col);
      node.style.gridRow = String(sk.row);
      node.className = `skill-node${unlocked ? ' unlocked' : ' locked'}${maxed ? ' maxed' : ''}${this.selectedSkillId === sk.id ? ' selected' : ''}`;
      node.innerHTML = `
        <div class="skill-node-icon">${sk.icon}</div>
        <div class="skill-node-name">${sk.name}</div>
        <div class="skill-node-lv">${lv} / ${sk.maxLv}</div>
      `;
      node.addEventListener('click', () => {
        this.sound.playUiClick();
        this.selectedSkillId = sk.id;
        this.renderSkillTree();
      });
      this.el.skillGrid.appendChild(node);
    }

    this.renderSkillDetail();
    requestAnimationFrame(() => this.drawSkillTreeLines());
  }

  drawSkillTreeLines() {
    const svg = this.el.skillLines;
    const viewport = document.getElementById('skill-tree-viewport');
    if (!svg || !viewport) return;

    const vRect = viewport.getBoundingClientRect();
    const scrollTop = viewport.scrollTop;
    const nodeEls = new Map();
    this.el.skillGrid.querySelectorAll('.skill-node').forEach(el => {
      nodeEls.set(el.dataset.skillId, el);
    });

    svg.setAttribute('width', String(viewport.clientWidth));
    svg.setAttribute('height', String(Math.max(viewport.scrollHeight, viewport.clientHeight)));
    svg.innerHTML = '';

    for (const sk of SKILL_TREE) {
      const toEl = nodeEls.get(sk.id);
      if (!toEl || !sk.requires) continue;
      const toR = toEl.getBoundingClientRect();
      const x2 = toR.left - vRect.left + toR.width / 2;
      const y2 = toR.top - vRect.top + scrollTop + toR.height / 2;

      for (const reqId of sk.requires) {
        const fromEl = nodeEls.get(reqId);
        if (!fromEl) continue;
        const fromR = fromEl.getBoundingClientRect();
        const x1 = fromR.left - vRect.left + fromR.width / 2;
        const y1 = fromR.top - vRect.top + scrollTop + fromR.height / 2;

        const active = this.store.getSkillLv(reqId) > 0;
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(x1));
        line.setAttribute('y1', String(y1));
        line.setAttribute('x2', String(x2));
        line.setAttribute('y2', String(y2));
        line.setAttribute('stroke', active ? 'rgba(56, 243, 255, 0.55)' : 'rgba(148, 163, 184, 0.2)');
        line.setAttribute('stroke-width', active ? '2.5' : '1.5');
        svg.appendChild(line);
      }
    }
  }

  renderSkillDetail() {
    const sk = SKILL_MAP[this.selectedSkillId] || SKILL_TREE[0];
    const lv = this.store.getSkillLv(sk.id);
    const unlocked = this.store.isSkillUnlocked(sk);
    const maxed = lv >= sk.maxLv;
    const cost = getSkillCost(sk, lv);

    this.el.sdName.textContent = `${sk.icon} ${sk.name}`;
    this.el.sdLevel.textContent = `Lv.${lv} / ${sk.maxLv}`;
    this.el.sdDesc.textContent = sk.desc(lv);

    if (maxed) {
      this.el.btnBuySkill.textContent = '已满级';
      this.el.btnBuySkill.disabled = true;
    } else if (!unlocked) {
      const reqNames = sk.requires.map(r => SKILL_MAP[r]?.name).join('、');
      this.el.sdDesc.textContent = `需先点亮前置节点【${reqNames}】`;
      this.el.btnBuySkill.textContent = '未解锁';
      this.el.btnBuySkill.disabled = true;
    } else {
      this.el.btnBuySkill.textContent = `✦ ${cost} 升级`;
      this.el.btnBuySkill.disabled = this.store.data.stardust < cost;
    }
  }

  // ==================== 融合图鉴渲染 ====================
  renderCodex() {
    const discovered = new Set(this.store.data.discoveredFusions);
    this.el.codexProgress.textContent = `${discovered.size} / ${FUSION_RECIPES.length}`;
    this.el.codexList.innerHTML = '';

    for (const r of FUSION_RECIPES) {
      const a = BASE_ORBS[r.pair[0]];
      const b = BASE_ORBS[r.pair[1]];
      const isFound = discovered.has(r.id);

      const item = document.createElement('div');
      item.className = `codex-item${isFound ? ' discovered' : ''}`;
      item.innerHTML = `
        <div class="codex-icon">${r.icon}</div>
        <div class="codex-body">
          <div class="codex-name-row">
            <span class="codex-name">${r.name}${isFound ? ' ✓' : ''}</span>
            <span class="codex-formula">${a.icon}${a.name} + ${b.icon}${b.name}</span>
          </div>
          <div class="codex-desc">${r.desc}</div>
        </div>
      `;
      this.el.codexList.appendChild(item);
    }
  }

  // ==================== 战斗 HUD 刷新 ====================
  updateHud(snap) {
    const hpPct = Math.max(0, Math.min(100, (snap.hp / snap.maxHp) * 100));
    this.el.hpFill.style.width = `${hpPct}%`;
    this.el.hpText.textContent = `${snap.hp} / ${snap.maxHp}`;

    const xpPct = Math.max(0, Math.min(100, (snap.xp / snap.xpNext) * 100));
    this.el.xpFill.style.width = `${xpPct}%`;
    this.el.xpBadge.textContent = `LV.${snap.level}`;

    const diffPrefix = snap.difficulty && snap.difficulty.id !== 'normal'
      ? `${snap.difficulty.name} · `
      : '';
    this.el.waveLabel.textContent = snap.endlessMode
      ? `♾️ WAVE ${snap.wave}`
      : `WAVE ${snap.wave} / ${WORLD.TOTAL_STAGE_WAVES}`;
    this.el.timerLabel.textContent = `${diffPrefix}${formatTime(snap.time)}`;
    this.el.runStardust.textContent = formatNum(snap.stardust);

    if (snap.combo >= 3) {
      this.el.comboBadge.classList.remove('hidden');
      this.el.comboCount.textContent = `${snap.combo}`;
    } else {
      this.el.comboBadge.classList.add('hidden');
    }

    if (snap.boss) {
      this.el.bossBox.classList.remove('hidden');
      this.el.bossName.textContent = snap.boss.name;
      this.el.bossHp.textContent = `${Math.max(0, Math.ceil(snap.boss.hp))} / ${snap.boss.maxHp}`;
      this.el.bossFill.style.width = `${Math.max(0, (snap.boss.hp / snap.boss.maxHp) * 100)}%`;
    } else {
      this.el.bossBox.classList.add('hidden');
    }

    this.el.touchHint.classList.toggle('hidden', !snap.showHint);

    // 渲染顶部弹珠槽位条
    let html = '';
    for (let i = 0; i < snap.maxSlots; i++) {
      const orb = snap.orbs[i];
      if (orb) {
        html += `<div class="orb-slot-pill${orb.isFused ? ' fused' : ''}" title="${orb.name}">${orb.icon}<span class="orb-slot-lvl">${orb.isFused ? '★' : orb.level}</span></div>`;
      } else {
        html += `<div class="orb-slot-pill empty">+</div>`;
      }
    }
    if (this.el.orbSlotsBar.dataset.lastHtml !== html) {
      this.el.orbSlotsBar.innerHTML = html;
      this.el.orbSlotsBar.dataset.lastHtml = html;
    }
  }

  // ==================== 升级三选一弹窗 ====================
  showLevelUpModal(choices, rerollsLeft) {
    this.el.levelupChoices.innerHTML = '';
    this.el.rerollLeft.textContent = String(rerollsLeft);
    this.el.btnReroll.disabled = rerollsLeft <= 0;

    for (const c of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `choice-card${c.synergyHint ? ' synergy' : ''}`;
      btn.innerHTML = `
        <div class="choice-icon">${c.icon}</div>
        <div class="choice-content">
          <div class="choice-head">
            <span class="choice-name">${c.name}</span>
            <span class="choice-tag ${c.tagClass}">${c.tag}</span>
          </div>
          <div class="choice-desc">${c.desc}</div>
          ${c.synergyHint ? `<div class="choice-synergy-hint">${c.synergyHint}</div>` : ''}
        </div>
      `;
      btn.addEventListener('click', () => {
        this.el.modalLevelUp.classList.add('hidden');
        this.actions.pickUpgrade(c);
      });
      this.el.levelupChoices.appendChild(btn);
    }

    this.el.modalLevelUp.classList.remove('hidden');
  }

  // ==================== 融合熔炉弹窗 ====================
  showFusionModal(pairs) {
    this.el.fusionOptions.innerHTML = '';

    if (pairs.length === 0) {
      this.el.fusionSubtitle.textContent =
        '当前尚无满足融合条件的两颗弹珠（需两颗 Lv.2+ 或任一颗 Lv.3）。你可以直接吸收融合核心能量，免费升级现有弹珠并获得星尘！';
      this.el.btnFusionSkip.classList.remove('hidden');
    } else {
      this.el.fusionSubtitle.textContent =
        '选择一组配方立即融合进化：释放毁天灭地的终极形态，并空出一个弹珠槽位继续构筑！';
      this.el.btnFusionSkip.classList.add('hidden');

      for (const pair of pairs) {
        const { slotA, slotB, recipe, isNamed } = pair;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fusion-option-btn';
        btn.innerHTML = `
          <div class="fusion-recipe-row">
            <span>${slotA.icon} ${slotA.name} Lv.${slotA.level}</span>
            <span>＋</span>
            <span>${slotB.icon} ${slotB.name} Lv.${slotB.level}</span>
            <span style="margin-left:auto;color:${isNamed ? '#ffd84d' : '#7ce8ff'}">${isNamed ? '★ 传说进化' : '✦ 双元素融合'}</span>
          </div>
          <div class="fusion-result-row">
            <span class="fusion-result-icon">${recipe.icon}</span>
            <div>
              <div class="fusion-result-name">${recipe.name}</div>
              <div class="fusion-result-desc">${recipe.desc}</div>
            </div>
          </div>
        `;
        btn.addEventListener('click', () => {
          this.el.modalFusion.classList.add('hidden');
          this.actions.executeFusion(pair);
        });
        this.el.fusionOptions.appendChild(btn);
      }
    }

    this.el.modalFusion.classList.remove('hidden');
  }

  showPauseModal(orbs, passives) {
    let chips = orbs.map(o => `<span class="pause-chip">${o.icon} ${o.name} ${o.isFused ? '★融合' : `Lv.${o.level}`}</span>`);
    for (const p of PASSIVES) {
      const lv = passives[p.id] || 0;
      if (lv > 0) chips.push(`<span class="pause-chip">${p.icon} ${p.name} Lv.${lv}</span>`);
    }
    this.el.pauseLoadout.innerHTML = chips.join('');
    this.syncSettingButtons();
    this.el.modalPause.classList.remove('hidden');
  }

  showBossVictoryModal(summary) {
    this.el.victoryStats.innerHTML = `
      <div class="summary-cell"><span>通关用时</span><strong>${formatTime(summary.time)}</strong></div>
      <div class="summary-cell"><span>最高单发伤害</span><strong>${formatNum(summary.bestSingleHit)}</strong></div>
      <div class="summary-cell"><span>最高弹射连击</span><strong>${summary.maxBounceCombo}</strong></div>
      <div class="summary-cell"><span>累计星尘</span><strong>+${formatNum(summary.stardustEarned)} ✦</strong></div>
    `;
    this.el.modalVictory.classList.remove('hidden');
  }

  showGameOverModal(summary) {
    const diffLabel = summary.difficultyName ? ` · ${summary.difficultyName}` : '';
    this.el.goBadge.textContent = `${summary.victory ? 'VICTORY' : 'RUN COMPLETE'}${diffLabel}`;
    this.el.goTitle.textContent = summary.victory
      ? `深渊制霸（${formatTime(summary.time)}）！`
      : summary.endless
      ? `止步无尽深渊 Wave ${summary.wave}`
      : `潜渊结束 · Wave ${summary.wave}（${formatTime(summary.time)}）`;
    this.el.goDust.textContent = `+${formatNum(summary.stardustEarned)} ✦`;

    this.el.goStats.innerHTML = `
      <div class="summary-cell"><span>抵达波次</span><strong>Wave ${summary.wave}</strong></div>
      <div class="summary-cell"><span>总击杀数</span><strong>${formatNum(summary.totalKills)}</strong></div>
      <div class="summary-cell"><span>峰值单发伤害</span><strong style="color:#ffd84d">${formatNum(summary.bestSingleHit)}</strong></div>
      <div class="summary-cell"><span>总造成伤害</span><strong>${formatNum(summary.totalDamage)}</strong></div>
      <div class="summary-cell"><span>最高弹射连击</span><strong>${summary.maxBounceCombo}</strong></div>
      <div class="summary-cell"><span>完成融合次数</span><strong>${summary.fusionsDone}</strong></div>
    `;

    this.el.goBuild.innerHTML = summary.orbs
      .map(o => `<span class="pause-chip">${o.icon} ${o.name} ${o.isFused ? '★' : `Lv.${o.level}`}</span>`)
      .join('');

    this.el.modalGameOver.classList.remove('hidden');
  }
}
