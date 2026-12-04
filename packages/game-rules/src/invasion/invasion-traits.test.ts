import { DamageKind, FormulaFamily } from '@daoyou/combat-core/enums';
import { createUnit } from '@daoyou/combat-core/units';
import { INVASION_ENEMY_CONTENT } from '@daoyou/game-content/invasion';
import {
  YOUDU_SKILL_ID,
  YOUDU_STATUS_ID,
  YOUDU_V6_DEFINITION,
} from '@daoyou/game-content/sects/youdu';
import { describe, expect, it } from 'vitest';
import { arenaBattle } from '../combat/arena.js';
import { daoyouFormulas } from '../combat/daoyou/formulas.js';
import { chooseEnemyCommand } from '../combat/enemies/commands.js';
import { generateEnemy } from '../combat/enemies/generator.js';
import { compileInvasionEncounter } from './encounter.js';

const { catalog } = INVASION_ENEMY_CONTENT;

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

describe('古魔面板特色', () => {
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
    expect(armor.name).toBe('凶爪魔卒');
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
    expect(heavy.attrs.speed).toBeLessThan(base.attrs.speed * 0.7);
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
    expect(specialist.amount).toBeGreaterThanOrEqual(
      Math.floor(regular.amount * 1.75),
    );
    expect(specialist.healer.plan.actions).toEqual(regular.healer.plan.actions);
    expect(specialist.healer.unit.name).toBe('回元魔侍');
    expect(specialist.healer.unit.attrs.maxHp).toBeLessThan(
      regular.healer.unit.attrs.maxHp * 0.7,
    );
  });

  it('实际编队能抽到全部面板特色', () => {
    const seen = new Set<string>();
    for (const wave of [1, 10, 19, 30, 40]) {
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
  });
});

it('同波的物理怪独立抽取灵觉，只有抽中的怪能攻击幽影遁中的目标', () => {
  const samples = Array.from({ length: 48 }, (_, seed) =>
    compileInvasionEncounter('渡劫', 19, seed),
  );
  const perception = 'beast.perception';
  const claws = samples.flatMap((encounter) =>
    encounter.units.flatMap((npc) =>
      encounter.sources[npc.id].id === 'claw' ? [{ encounter, npc }] : [],
    ),
  );
  const withPerception = claws.find(({ npc }) =>
    npc.passives?.includes(perception),
  );
  const withoutPerception = claws.find(
    ({ npc }) => !npc.passives?.includes(perception),
  );
  if (!withPerception || !withoutPerception)
    throw new Error('同一物理模板应可抽到有、无灵觉的实例');
  expect(
    samples.some(({ units }) =>
      units.every(({ passives }) => !passives?.includes(perception)),
    ),
  ).toBe(true);

  const { definition: stealth } = YOUDU_V6_DEFINITION.skills.find(
    ({ definition }) => definition.id === YOUDU_SKILL_ID.Stealth,
  )!;
  const player = {
    id: 'youdu',
    name: '幽都弟子',
    kind: 'player' as const,
    side: 0 as const,
    level: 170,
    attrs: { hp: 100000, mp: 10000, speed: 10000 },
    skills: [stealth.id],
  };

  for (const { encounter, npc } of [withPerception, withoutPerception]) {
    const detects = npc.passives?.includes(perception) ?? false;
    const displayed = encounter.appearances[npc.id].enemyHints?.actions.some(
      (hint) => hint.startsWith('灵觉'),
    );
    expect(Boolean(displayed)).toBe(detects);
    const battle = arenaBattle({
      seed: 7,
      invasion: { teamId: 'test', wave: 19, endsAt: 0 },
      skills: [...encounter.skills, stealth],
      statusDefs: [...encounter.statusDefs, ...YOUDU_V6_DEFINITION.statuses],
      units: [player, npc],
    });
    battle.submit(player.id, {
      type: 'skill',
      skillId: stealth.id,
      targets: [player.id],
    });
    battle.submit(npc.id, { type: 'defend' });
    battle.lockAndResolve();
    const options = battle.queryCommands(npc.id);
    expect(options.attackTargetIds).toEqual(detects ? [player.id] : []);
    const action = chooseEnemyCommand(
      battle.snapshot(),
      battle.unit(npc.id),
      encounter.plans[npc.id],
      options,
    )!;
    expect(action).toEqual(
      detects
        ? { type: 'skill', skillId: 'hunt.minion.strike', targets: [player.id] }
        : { type: 'defend' },
    );
    battle.submit(player.id, { type: 'defend' });
    battle.submit(npc.id, action);
    battle.lockAndResolve();
    expect(battle.unit(player.id).attrs.hp < player.attrs.hp).toBe(detects);
    expect(battle.unit(player.id).statuses).toContainEqual(
      expect.objectContaining({ id: YOUDU_STATUS_ID.Stealth }),
    );
  }
});
