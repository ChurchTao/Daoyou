import { DamageKind, FormulaFamily } from '@daoyou/combat-core/enums';
import { createUnit } from '@daoyou/combat-core/units';
import {
  INVASION_ENEMY_REVISION,
  invasionEnemyCatalog,
} from '@daoyou/game-content/invasion';
import { describe, expect, it } from 'vitest';
import { arenaBattle } from '../combat/arena.js';
import { daoyouFormulas } from '../combat/daoyou/formulas.js';
import { generateEnemy } from '../combat/enemies/generator.js';
import { compileInvasionEncounter } from './encounter.js';

const { catalog } = invasionEnemyCatalog(INVASION_ENEMY_REVISION);

function generate(templateId: string, variantId: string) {
  return generateEnemy(catalog, {
    templateId,
    variantId,
    rank: 'elite',
    side: 1,
    slot: 0,
    level: 50,
    unitId: 'npc',
    spawnKey: 'npc',
    seed: 7,
    scale: { healPower: 6 },
  });
}

function unit(templateId: string, variantId: string) {
  return createUnit(generate(templateId, variantId).unit, 0);
}

describe('古魔 v4 面板特色', () => {
  it('速度、厚血与攻防方向在同模板上拉开差异，并留下明确弱点', () => {
    const base = unit('claw', 'standard');
    const armor = unit('claw', 'armored');
    const spellBase = unit('flame', 'standard');
    const spellWard = unit('flame', 'spellward');
    const normalGuard = unit('guard', 'standard');
    const glassGuard = unit('guard', 'dual-ward');
    const fleet = unit('flame', 'fleet');
    const brute = unit('brute', 'standard');
    const stout = unit('brute', 'stout');
    const attacker = {
      ...base,
      kind: 'player' as const,
      attrs: { ...base.attrs, physicalAtk: 570, magicAtk: 345 },
    };
    const damage = (
      target: typeof base,
      kind: typeof DamageKind.Physical | typeof DamageKind.Spell,
    ) =>
      daoyouFormulas.baseDamage({
        source: attacker,
        target,
        kind,
        family:
          kind === DamageKind.Physical
            ? FormulaFamily.Physical
            : FormulaFamily.Spell,
        coeff: 1,
        power: 0,
        fury: false,
      });
    expect(armor.name).toBe('高物防·凶爪魔卒');
    expect(damage(armor, DamageKind.Physical)).toBeLessThan(
      damage(base, DamageKind.Physical) * 0.5,
    );
    expect(damage(armor, DamageKind.Spell)).toBeGreaterThan(
      damage(base, DamageKind.Spell) * 1.3,
    );
    expect(damage(spellWard, DamageKind.Spell)).toBeLessThan(
      damage(spellBase, DamageKind.Spell) * 0.55,
    );
    expect(damage(spellWard, DamageKind.Physical)).toBeGreaterThan(
      damage(spellBase, DamageKind.Physical) * 1.2,
    );
    expect(glassGuard.attrs.maxHp).toBeLessThanOrEqual(
      normalGuard.attrs.maxHp * 0.51,
    );
    expect(glassGuard.attrs.physicalDef).toBeGreaterThan(
      normalGuard.attrs.physicalDef * 1.58,
    );
    expect(glassGuard.attrs.magicDef).toBeGreaterThan(
      normalGuard.attrs.magicDef * 1.58,
    );
    expect(fleet.attrs.speed).toBeGreaterThan(spellBase.attrs.speed * 1.6);
    expect(fleet.attrs.maxHp).toBeLessThan(spellBase.attrs.maxHp * 0.74);
    expect(stout.attrs.maxHp).toBeGreaterThan(brute.attrs.maxHp * 1.85);
    expect(stout.attrs.physicalDef).toBeLessThan(
      brute.attrs.physicalDef * 0.77,
    );
  });

  it('强攻增强实际伤害差额，高闪避和封印特色实际改变命中率', () => {
    const base = unit('claw', 'standard');
    const heavy = unit('claw', 'heavy-strike');
    const quick = unit('claw', 'swift-strike');
    const flame = unit('flame', 'standard');
    const fireCannon = unit('flame', 'heavy-spell');
    const evasive = unit('claw', 'evasive');
    const seal = unit('seal', 'standard');
    const focused = unit('seal', 'seal-focus');
    const resistant = unit('seal', 'sealed-mind');
    const trained = {
      ...base,
      attrs: { ...base.attrs, hit: 220, sealResist: 210 },
    };
    expect(heavy.attrs.physicalAtk - 430).toBeGreaterThan(
      (base.attrs.physicalAtk - 430) * 1.6,
    );
    expect(heavy.attrs.speed).toBeLessThan(base.attrs.speed * 0.65);
    expect(quick.attrs.speed).toBeGreaterThan(base.attrs.speed * 1.35);
    expect(quick.attrs.maxHp).toBeLessThan(base.attrs.maxHp * 0.6);
    expect(fireCannon.attrs.magicAtk - 510).toBeGreaterThan(
      (flame.attrs.magicAtk - 510) * 1.55,
    );
    expect(
      daoyouFormulas.physicalHitChance(trained, base) -
        daoyouFormulas.physicalHitChance(trained, evasive),
    ).toBeGreaterThan(0.45);
    expect(
      daoyouFormulas.sealHitChance(focused, trained, 50, 95) -
        daoyouFormulas.sealHitChance(seal, trained, 50, 95),
    ).toBeGreaterThan(0.3);
    expect(
      daoyouFormulas.sealHitChance(seal, seal, 50, 95) -
        daoyouFormulas.sealHitChance(seal, resistant, 50, 95),
    ).toBeGreaterThan(0.35);
  });

  it('高治疗通过治疗强度提高实际单次回元量，同时与普通治疗共享出手限制', () => {
    const recover = (variantId: string) => {
      const healer = generate('healer', variantId);
      const ally = {
        ...healer.unit,
        id: 'ally',
        slot: 1,
        attrs: { ...healer.unit.attrs, maxHp: 12000, hp: 1000 },
      };
      const enemy = { ...ally, id: 'enemy', side: 0 as const };
      const skill = healer.skills.find(
        ({ id }) => id === 'enemy.panel-restoration',
      )!;
      const battle = arenaBattle({
        seed: 7,
        units: [healer.unit, ally, enemy],
        skills: healer.skills,
        statusDefs: healer.statusDefs,
      });
      battle.submit(healer.unit.id!, {
        type: 'skill',
        skillId: skill.id,
        targets: [ally.id],
      });
      battle.submit(ally.id, { type: 'defend' });
      battle.submit(enemy.id, { type: 'defend' });
      battle.lockAndResolve();
      const event = battle
        .log()
        .find((entry) => entry.type === 'heal' && entry.targetId === ally.id);
      if (event?.type !== 'heal') throw new Error('预期的回元未发生');
      return { healer, amount: event.amount };
    };
    const regular = recover('standard');
    const specialist = recover('ample-heal');
    expect(specialist.amount).toBeGreaterThan(regular.amount * 1.75);
    expect(specialist.healer.plan.actions).toEqual(regular.healer.plan.actions);
    expect(specialist.healer.unit.name).toBe('高治疗·回元魔侍');
    expect(specialist.healer.unit.attrs.maxHp).toBeLessThan(
      regular.healer.unit.attrs.maxHp * 0.7,
    );
  });

  it('实际编队能抽到全部面板特色，已锁定 v3 的期次仍使用旧特色', () => {
    const seen = new Set<string>();
    for (const wave of [1, 7, 16, 30]) {
      for (let seed = 1; seed <= 72; seed++) {
        for (const source of Object.values(
          compileInvasionEncounter('金丹', wave, seed).sources,
        )) {
          if (source.kind === 'template')
            source.traits?.forEach((id) => seen.add(id));
        }
      }
    }
    expect(
      [...Object.keys(catalog.statTraits ?? {})].every((id) => seen.has(id)),
    ).toBe(true);
    const legacy = invasionEnemyCatalog('invasion-enemies.v3').catalog;
    expect(legacy.statTraits?.swift.scale.speed).toBe(1.2);
    expect(legacy.statTraits?.['heavy-strike']).toBeUndefined();
    expect(legacy.skillDefs.has('enemy.panel-restoration')).toBe(false);
  });
});
