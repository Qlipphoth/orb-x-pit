import { SKILL_TREE, SKILL_MAP, getSkillCost, HEROES } from './config.js';

const STORAGE_KEY = 'orb_x_pit_save_v1';

const DEFAULT_SAVE = {
  stardust: 0,
  skills: {},
  unlockedHeroes: ['ranger', 'hacker'],
  selectedHero: 'ranger',
  selectedDifficulty: 'normal',
  discoveredFusions: [],
  bestWave: 0,
  bestSingleHit: 0,
  totalRuns: 0,
  settings: {
    sfx: true,
    vibration: true,
    smartAim: true,
  },
};

export class SaveStore {
  constructor() {
    this.data = this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_SAVE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_SAVE),
        ...parsed,
        skills: { ...(parsed.skills || {}) },
        settings: { ...DEFAULT_SAVE.settings, ...(parsed.settings || {}) },
        unlockedHeroes: Array.isArray(parsed.unlockedHeroes)
          ? Array.from(new Set([...DEFAULT_SAVE.unlockedHeroes, ...parsed.unlockedHeroes]))
          : [...DEFAULT_SAVE.unlockedHeroes],
        discoveredFusions: Array.isArray(parsed.discoveredFusions)
          ? parsed.discoveredFusions
          : [],
      };
    } catch {
      return structuredClone(DEFAULT_SAVE);
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota / private mode issues
    }
  }

  getSkillLv(id) {
    return this.data.skills[id] || 0;
  }

  isSkillUnlocked(skill) {
    if (!skill.requires || skill.requires.length === 0) return true;
    return skill.requires.every(reqId => this.getSkillLv(reqId) > 0);
  }

  canAffordAnySkill() {
    for (const sk of SKILL_TREE) {
      const lv = this.getSkillLv(sk.id);
      if (lv >= sk.maxLv) continue;
      if (!this.isSkillUnlocked(sk)) continue;
      if (this.data.stardust >= getSkillCost(sk, lv)) return true;
    }
    return false;
  }

  buySkill(id) {
    const sk = SKILL_MAP[id];
    if (!sk) return false;
    const lv = this.getSkillLv(id);
    if (lv >= sk.maxLv || !this.isSkillUnlocked(sk)) return false;
    const cost = getSkillCost(sk, lv);
    if (this.data.stardust < cost) return false;
    this.data.stardust -= cost;
    this.data.skills[id] = lv + 1;
    this.save();
    return true;
  }

  respecSkills() {
    let refund = 0;
    for (const sk of SKILL_TREE) {
      const lv = this.getSkillLv(sk.id);
      for (let i = 0; i < lv; i++) {
        refund += getSkillCost(sk, i);
      }
    }
    if (refund <= 0) return 0;
    this.data.stardust += refund;
    this.data.skills = {};
    this.save();
    return refund;
  }

  unlockHero(heroId) {
    const hero = HEROES.find(h => h.id === heroId);
    if (!hero) return false;
    if (this.data.unlockedHeroes.includes(heroId)) return true;
    if (this.data.stardust < hero.unlockCost) return false;
    this.data.stardust -= hero.unlockCost;
    this.data.unlockedHeroes.push(heroId);
    this.data.selectedHero = heroId;
    this.save();
    return true;
  }

  selectHero(heroId) {
    if (!this.data.unlockedHeroes.includes(heroId)) return false;
    this.data.selectedHero = heroId;
    this.save();
    return true;
  }

  selectDifficulty(diffId) {
    this.data.selectedDifficulty = diffId;
    this.save();
    return true;
  }

  discoverFusion(fusionId) {
    if (!fusionId) return;
    if (!this.data.discoveredFusions.includes(fusionId)) {
      this.data.discoveredFusions.push(fusionId);
      this.save();
    }
  }

  recordRun({ stardustEarned, wave, bestHit }) {
    this.data.stardust += Math.max(0, Math.floor(stardustEarned));
    this.data.totalRuns += 1;
    if (wave > this.data.bestWave) this.data.bestWave = wave;
    if (bestHit > this.data.bestSingleHit) this.data.bestSingleHit = Math.floor(bestHit);
    this.save();
  }

  getSkillModifiers() {
    const lv = (id) => this.getSkillLv(id);
    return {
      damageMult: 1 + lv('atk_power') * 0.1,
      critChanceBonus: lv('crit_chance') * 0.05,
      critDamageBonus: lv('super_crit') * 0.25,
      superCritThresholdBonus: lv('super_crit') * 0.06,
      bounceBonus: lv('bounce_master'),
      bounceScaleBonus: lv('bounce_master') * 0.03,
      maxHpBonus: lv('max_hp') * 25,
      extraSubBalls: lv('start_sub'),
      magnetMult: 1 + lv('magnet_greed') * 0.2,
      fusionDamageMult: 1 + lv('fusion_amp') * 0.22,
      maxOrbSlots: 4 + lv('extra_slot'),
      stardustMult: 1 + lv('stardust_boost') * 0.2,
      startingRerolls: 1 + Math.ceil(lv('stardust_boost') / 2),
    };
  }
}
