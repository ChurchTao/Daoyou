import { describe, expect, it } from 'vitest';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { applyBarrier, applyStatus } from '@daoyou/combat-core';
import type { Command, CreateBattleInput, SkillDef, Unit } from '@daoyou/combat-core/types';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { JIUJIE_V6_DEFINITION as definition, JIUJIE_PATH_ID as Path, JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status } from '@daoyou/game-content/sects/jiujie';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { automaticCommands } from '../combat/auto.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';
import { canSelectMeridianNode } from './meridian-selection.js';

const rage = 'combat.resource.rage';
const cast = (skillId: string, ...targets: string[]): Command => ({ type: 'skill', skillId, targets });
const physicalHit = 'test.physical';
const spellHit = 'test.spell';
const fixedHit = 'test.fixed';
const sealId = 'test.seal';
const specialSealId = 'test.revive_ban';
const applySealId = 'test.apply_seal';
const art = 'test.art';
const ordinaryBuff = 'test.buff';
const setShield = 'test.set_shield';

const skills: SkillDef[] = [
  { id: physicalHit, name: '物理', tags: ['physical'], targeting: { side: 'enemy' }, effects: [{ type: 'physicalHit', coeff: 1, power: 100 }] },
  { id: spellHit, name: '法术', tags: ['spell'], targeting: { side: 'enemy' }, effects: [{ type: 'spellHit', coeff: 1, power: 500, targeting: { side: 'enemy' } }] },
  { id: fixedHit, name: '固定', tags: ['spell'], targeting: { side: 'enemy' }, effects: [{ type: 'fixedHit', power: 2000 }] },
  { id: applySealId, name: '双封', tags: ['seal'], targeting: { side: 'enemy' }, effects: [{ type: 'applyStatus', statusId: sealId, duration: 3, hit: 'seal' }] },
  { id: art, name: '器诀', tags: ['art'], targeting: { side: 'self' }, effects: [] },
  { id: setShield, name: '护体', tags: ['support'], targeting: { side: 'self' }, effects: [] },
];
const attrs = {
  hp: 5000, maxHp: 5000, mp: 2000, maxMp: 2000, speed: 100,
  physicalAtk: 1000, physicalDef: 500, magicAtk: 500, magicDef: 400,
  critRate: 0, spellCritRate: 0, physicalFuryRate: 0,
};

function setup(pathId: string = Path.Law, level = 120, nodes: Record<number, number> = {}) {
  const path = definition.paths.find(path => path.id === pathId)!;
  const progress = createEmptySectCombatProgressV6('jiujie', path.id,
    Object.fromEntries(definition.methods.map(method => [method.id, level])));
  const depth = Math.max(0, ...Object.keys(nodes).map(Number));
  progress.meridianDepth = depth;
  progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds =
    Array.from({ length: depth }, (_, index) => path.nodes.find(node =>
      node.layer === index + 1 && node.slot === (nodes[index + 1] ?? 2))!.id);
  const compiled = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  const p = compiled.projection;
  const input: CreateBattleInput = {
    seed: 19, versions: { ...versions, autoPolicyVersion: AUTO_POLICY_VERSION },
    ruleset: {
      ...daoyouRulesetV6,
      formulas: {
        ...daoyouRulesetV6.formulas, physicalHitChance: () => 1, sealHitChance: () => 1,
        fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
      },
      decideCommand: () => cast(art),
      bindBattleRules(ctx) {
        daoyouRulesetV6.bindBattleRules?.(ctx);
        ctx.hooks.on('beforeSkillEffects', ({ source, skillId }) => {
          if (source?.id !== 't1' || skillId !== setShield) return;
          const target = ctx.state.units.find(unit => unit.id === 's')!;
          applyStatus(ctx, target, Status.Ward, 3, target.id);
          applyBarrier(ctx, target, target, {
            id: Status.Ward, kind: Status.Ward, name: '天罡护体', amount: 1080,
            duration: 3, linkedStatusId: Status.Ward, damageKinds: ['spell'],
          });
        });
      },
    },
    skills: [...p.skills, ...skills],
    statusDefs: [
      ...p.statusDefs,
      { id: sealId, kind: sealId, name: '双封', school: 'bailu', category: 'control', isSeal: true, sealScope: 'attackAndSkills' },
      { id: specialSealId, kind: specialSealId, name: '禁复活', school: 'youdu', category: 'control', isSeal: true, blocksRevive: true, dispellable: false },
      { id: ordinaryBuff, kind: ordinaryBuff, name: '法防', category: 'buff', attrMods: { magicDef: 200 } },
    ],
    units: [
      { id: 's', name: '九劫', side: 0, kind: 'player', level: 180, attrs, tags: p.unitTags,
        skills: [...p.activeSkillIds, art], passives: p.passiveSkillIds, skillLevels: p.skillLevels,
        skillOverrides: p.skillOverrides, resources: [{ id: rage, name: '战意', current: 150, max: 150 }] },
      { id: 'a', name: '队友', side: 0, kind: 'player', attrs: { ...attrs, speed: 80 }, skills: [art] },
      ...Array.from({ length: 3 }, (_, index) => ({
        id: 't' + index, name: '木人' + index, side: 1 as const, kind: 'npc' as const, level: 180,
        attrs: { ...attrs, speed: 140 - index }, skills: skills.map(skill => skill.id),
      })),
    ],
  };
  return { input, battle: createBattle(input), p, progress };
}

type Battle = ReturnType<typeof createBattle>;
const quote = (battle: Battle, id: string) => battle.queryCommands('s').skills.find(skill => skill.skillId === id)!;
const marked = (unit: Unit, owner: string) => unit.statuses.some(status => status.id === Status.Electric && status.sourceId === owner);
function damage(battle: Battle, source = 's') {
  return battle.log().flatMap(event => event.type === 'damage' && event.sourceId === source ? [event.amount] : []);
}
function round(battle: Battle, commands: Record<string, Command> = {}) {
  for (const [id, command] of Object.entries(commands)) battle.submit(id, command);
  battle.lockAndResolve();
}

describe('九劫天宫手游化', () => {
  it('六卷整数面板、解锁、单槽进阶和流派权限', () => {
    const at1 = setup(Path.Law, 1).p;
    expect(at1.activeSkillIds).toEqual([Skill.DivineGuardian, Skill.ThunderSlash, Skill.Sweep]);
    expect(setup(Path.Law, 29).p.skills.find(s => s.id === Skill.ThunderSlash)?.name).toBe('天雷斩');
    expect(setup(Path.Law, 30).p.skills.find(s => s.id === Skill.ThunderSlash)?.name).toBe('霹雳');
    const { p } = setup(Path.Thunder, 180);
    expect(p.activeSkillIds).toContain(Skill.Tribulation);
    expect(p.activeSkillIds).not.toContain(Skill.ThunderSlash);
    expect(p.resources).toEqual([]);
    expect(Object.fromEntries(p.panel.map(row => [row.attr, row.value]))).toMatchObject({
      physicalAtk: 270, sealHit: 36, magicAtk: 207, magicDef: 108, maxHp: 270, speed: 63,
    });
    expect(p.panel.filter(row => row.attr === 'sealResist').map(row => row.value)).toEqual([54, 18]);
    expect(setup(Path.Thunder, 20).p.activeSkillIds).toContain(Skill.Absorb);
    expect(setup(Path.Thunder, 34).p.activeSkillIds).not.toContain(Skill.FiveThunder);
  });

  it('每派第六层三条来路均可接唯一终点，侧翼自动生效', () => {
    for (const path of definition.paths) {
      const terminal = path.nodes.filter(node => node.layer === 7 && !node.automatic);
      expect(terminal.map(node => node.slot)).toEqual([2]);
      for (let slot = 1; slot <= 3; slot++) {
        const next = setup(path.id, 180, { 6: slot, 7: 2 });
        expect(canSelectMeridianNode(path, next.progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds, terminal[0])).toBe(true);
        expect(next.p.panel).toContainEqual({ attr: 'maxHp', value: 360, mode: 'add' });
      }
    }
  });

  it.each([[5000, [770, 577, 385]], [500, [770, 577, 577]]])('飞霆首击气血 %s 对应副目标序位', (hp, amounts) => {
    const { battle } = setup();
    battle.unit('t0').attrs.hp = hp;
    expect(quote(battle, Skill.Sweep).costs.mp).toBe(110);
    round(battle, { s: cast(Skill.Sweep, 't0') });
    expect(damage(battle)).toEqual(amounts);
    expect(battle.unit('s').flags.skipNextAction).toBe(false);
  });

  it('万钧按锁定人数统一分灵，风雷只收自己的电芒并先拆法防', () => {
    const { battle } = setup(Path.Thunder);
    const hp = battle.unit('t0').attrs.hp;
    for (const [id, rounds] of [[ordinaryBuff, 4], [Status.Electric, 3]] as const) battle.applyStatus('t0', id, rounds, 't1');
    round(battle, { s: cast(Skill.Thunderstorm, 't0') });
    expect(damage(battle)).toEqual([281, 421, 421]);
    expect(battle.unit('t0').attrs.hp).toBe(hp - 281);
    expect(marked(battle.unit('t0'), 's')).toBe(true);
    expect(marked(battle.unit('t0'), 't1')).toBe(true);
    round(battle, { s: cast(Skill.Absorb, 't0') });
    expect(damage(battle).at(-1)).toBe(745);
    expect(marked(battle.unit('t0'), 's')).toBe(false);
    expect(marked(battle.unit('t0'), 't1')).toBe(true);
    expect(battle.unit('t0').statuses.some(status => status.id === ordinaryBuff)).toBe(false);
    for (const target of ['t1', 't2']) expect(marked(battle.unit(target), 's')).toBe(true);
  });

  it.each([[1, 528], [2, 475], [3, 421]])('万钧锁定 %s 名敌人时按相应基准分灵', (count, amount) => {
    const { battle } = setup(Path.Thunder);
    for (let index = count; index < 3; index++) battle.unit('t' + index).flags.benched = true;
    round(battle, { s: cast(Skill.Thunderstorm, 't0') });
    expect(damage(battle)).toEqual(Array.from({ length: count }, () => amount));
  });

  it('踏雷终点收印亲自击倒时只向未印的两名存活敌人铺印', () => {
    const { battle } = setup(Path.Thunder, 120, { 7: 2 });
    battle.unit('t0').attrs.hp = 300;
    battle.applyStatus('t0', Status.Electric, 3, 's');
    battle.applyStatus('t1', Status.Electric, 3, 'a');
    round(battle, { s: cast(Skill.Absorb, 't0') });
    expect(battle.unit('t0').flags.dead).toBe(true);
    expect([marked(battle.unit('t1'), 's'), marked(battle.unit('t1'), 'a'), marked(battle.unit('t2'), 's')])
      .toEqual([true, true, true]);
  });

  it('霹雳终点强化首击，只有击破才让最后一目标使用较高倍率', () => {
    const { battle } = setup(Path.Law, 120, { 7: 2 });
    battle.unit('t0').attrs.hp = 500;
    round(battle, { s: cast(Skill.Tribulation, 't0') });
    expect(damage(battle)).toEqual([1300, 693, 693]);
    expect(battle.unit('s').attrs.hp).toBe(4650);
    expect(quote(battle, Skill.Tribulation).costs.hp).toBe(500);
  });

  it('乱流只给每串连续成功施放的第二回合', () => {
    const { battle } = setup(Path.Thunder, 120, { 1: 3 });
    const discounts = [105, 90, 105];
    for (const expected of discounts) {
      expect(quote(battle, Skill.Thunderstorm).costs.mp).toBe(expected);
      round(battle, { s: cast(Skill.Thunderstorm, 't0') });
    }
    round(battle);
    expect(quote(battle, Skill.Thunderstorm).costs.mp).toBe(105);
  });

  it('五雷固定伤害削当前血量并封顶，物理与固伤绕过法术盾', () => {
    const { battle } = setup(Path.Thunder);
    battle.unit('t0').attrs.hp = battle.unit('t0').attrs.maxHp = 20000;
    round(battle, { s: cast(Skill.FiveThunder, 't0') });
    expect(damage(battle)).toEqual([1800]);
    round(battle, { s: cast(Skill.DivineGuardian) });
    expect(battle.unit('s').barriers[0].current).toBe(1080);
    round(battle, { t0: cast(physicalHit, 's'), t1: cast(fixedHit, 's'), t2: cast(spellHit, 's') });
    expect(battle.unit('s').barriers[0].current).toBe(480);
    expect(battle.unit('s').attrs.hp).toBe(2250);
    round(battle);
    expect(battle.unit('s').barriers).toEqual([]);
  });

  it('渡劫锁定后，破盾即取消且保留原有战意与血费，快照恢复保持锁定', () => {
    const { battle, input } = setup();
    round(battle, { s: cast(Skill.DivineGuardian) });
    expect(quote(battle, Skill.Tribulation).costs).toMatchObject({ hp: 0, barrier: { id: Status.Ward } });
    battle.submit('s', cast(Skill.Tribulation, 't0'));
    const restored = restoreBattle(input, battle.snapshot(), [...battle.log()]);
    restored.unit('s').barriers[0].current = 20;
    const resolve = (b: Battle) => {
      round(b, { t0: cast(spellHit, 's') });
      expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 's', reason: 'barrier-cost-lost' }));
      expect(b.log()).not.toContainEqual(expect.objectContaining({ type: 'hpCost', unitId: 's' }));
      expect(b.unit('s').resources.find(resource => resource.id === rage)?.current).toBe(150);
      expect(damage(b)).toEqual([]);
    };
    resolve(restored);
  });

  it('气势的血费严格要求剩余气血为正，失败保留本场首次优惠', () => {
    const { battle } = setup(Path.Law, 120, { 6: 2 });
    battle.unit('s').attrs.hp = 350;
    expect(quote(battle, Skill.Tribulation)).toMatchObject({ canExecuteNow: false, costs: { hp: 350 } });
    round(battle, { s: cast(Skill.Tribulation, 't0') });
    expect(battle.unit('s').attrs.hp).toBe(350);
    expect(quote(battle, Skill.Tribulation).costs.hp).toBe(350);
    battle.unit('s').attrs.hp = 351;
    round(battle, { s: cast(Skill.Tribulation, 't0') });
    expect(battle.unit('s').attrs.hp).toBe(1);
    expect(quote(battle, Skill.Tribulation).costs.hp).toBe(500);
  });

  it('渡劫依下令时气血报价，晚到护体保留，踏雷伤害为法术', () => {
    const { battle } = setup(Path.Thunder);
    expect(quote(battle, Skill.Tribulation).costs.hp).toBe(500);
    battle.submit('s', cast(Skill.Tribulation, 't0'));
    round(battle, { t1: cast(setShield) });
    expect(battle.unit('s').attrs.hp).toBe(4500);
    expect(battle.unit('s').barriers[0].current).toBe(1080);
    expect(battle.unit('s').resources.find(resource => resource.id === rage)?.current).toBe(20);
    expect(damage(battle)).toEqual([673, 505, 421]);
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'damage', kind: 'spell', sourceId: 's' }));
  });

  it('宁心只解一项普通封印，施法者被封神通时仍受限制', () => {
    const { battle } = setup();
    round(battle, { s: cast(Skill.Calm, 'a') });
    expect(battle.unit('a').statuses).toEqual([]);

    battle.applyStatus('a', sealId, 4, 't0');
    battle.applyStatus('a', specialSealId, 4, 't0');
    round(battle, { s: cast(Skill.Calm, 'a') });
    expect(battle.unit('a').statuses.map(status => status.id)).toEqual([specialSealId]);

    battle.applyStatus('s', sealId, 4, 't0');
    const mana = battle.unit('s').attrs.mp;
    expect(quote(battle, Skill.Calm).canExecuteNow).toBe(false);
    round(battle, { s: cast(Skill.Calm, 's') });
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 's', reason: 'seal-attackAndSkills' }));
    expect(battle.unit('s').statuses.map(status => status.id)).toContain(sealId);
    expect(battle.unit('s').attrs.mp).toBe(mana);
  });

  it('镇妖按两回合自然到期，先结算的防御不会消费后施加的封印', () => {
    const { battle } = setup();
    battle.unit('t0').attrs.speed = 50;
    round(battle, { t0: { type: 'defend' }, s: cast(Skill.Suppress, 't0') });
    expect(battle.unit('t0').statuses.find(status => status.id === Status.Suppress)?.remainingRounds).toBe(1);
    round(battle, { t0: cast(art) });
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', reason: 'seal-arts', unitId: 't0' }));
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'statusRemoved', reason: 'expired', statusId: Status.Suppress }));
    expect(battle.unit('t0').statuses).toEqual([]);
  });

  it('镇妖命中后挡住本轮器诀，下一回合普攻不受封印', () => {
    const { battle } = setup();
    battle.unit('t0').attrs.speed = 50;
    round(battle, { t0: cast(art), s: cast(Skill.Suppress, 't0') });
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', reason: 'seal-arts', unitId: 't0' }));
    expect(battle.unit('t0').statuses.find(status => status.id === Status.Suppress)?.remainingRounds).toBe(1);
    round(battle, { t0: { type: 'attack', target: 's' } });
    expect(damage(battle, 't0').length).toBe(1);
  });

  it('驱散优先相同且同回合施加时，保留实际施加顺序', () => {
    const { input } = setup(Path.Thunder);
    input.statusDefs!.push(
      { id: 'test.aaa_buff', kind: 'test.aaa_buff', name: '后施增益', category: 'buff' },
      { id: 'test.aaa_seal', kind: 'test.aaa_seal', name: '后施双封', school: 'bailu', category: 'control', isSeal: true, sealScope: 'attackAndSkills' },
    );
    const battle = createBattle(input);
    battle.applyStatus('a', sealId, 5, 't0');
    battle.applyStatus('a', 'test.aaa_seal', 5, 't0');
    battle.applyStatus('t0', ordinaryBuff, 5);
    battle.applyStatus('t0', 'test.aaa_buff', 5);
    battle.applyStatus('t0', Status.Electric, 3, 's');
    round(battle, { s: cast(Skill.Calm, 'a') });
    expect(battle.unit('a').statuses.map(status => status.id)).toEqual(['test.aaa_seal']);
    round(battle, { s: cast(Skill.Absorb, 't0') });
    expect(battle.unit('t0').statuses.map(status => status.id)).toEqual(['test.aaa_buff']);
  });

  it('雷霆汹涌对护盾全吸收但确认命中的存活目标仍铺电芒', () => {
    const { battle } = setup(Path.Thunder, 120, { 4: 1 });
    battle.unit('t0').barriers.push({
      id: 'test.shield', kind: 'test.shield', sourceId: 't0', name: '测试盾',
      current: 2500, remainingRounds: 3, appliedRound: 1,
    });
    round(battle, { s: cast(Skill.Tribulation, 't0') });
    expect(battle.unit('t0').attrs.hp).toBe(5000);
    expect(battle.unit('t0').barriers[0].current).toBe(1827);
    expect(marked(battle.unit('t0'), 's')).toBe(true);
  });

  it('飞霆补位击倒临时首目标时使用常态副目标档', () => {
    const { input } = setup(Path.Law, 120, { 5: 1, 6: 1 });
    input.units.push({ ...input.units[4], id: 't3', slot: 3 });
    const battle = createBattle(input);
    battle.unit('a').skills.push(fixedHit);
    battle.unit('a').attrs.speed = 200;
    battle.unit('t0').attrs.hp = 400;
    battle.unit('t1').attrs.hp = 500;
    round(battle, { a: cast(fixedHit, 't0'), s: cast(Skill.Sweep, 't0') });
    expect(damage(battle)).toEqual([770, 577, 385]);
    expect(battle.unit('s').attrs.mp).toBe(1890);
  });

  it('苏醒只用敌方实际掉血判断，优先解普通双封并保留禁复活', () => {
    const { battle } = setup(Path.Law, 120, { 4: 2 });
    battle.applyStatus('s', sealId, 4, 't0');
    battle.applyStatus('s', specialSealId, 4, 't0');
    round(battle, { t0: cast(fixedHit, 's') });
    expect(battle.unit('s').statuses.map(s => s.id)).toEqual([specialSealId]);
    expect(battle.log()).toContainEqual(expect.objectContaining({ mechanicId: 'jiujie.suxing' }));
    battle.applyStatus('s', sealId, 4, 't0');
    round(battle, { t0: cast(fixedHit, 's') });
    expect(battle.unit('s').statuses.map(s => s.id)).toContain(sealId);
  });

  it('自定义战术的收益最高识别飞霆击破，且不读取对手隐私面板', () => {
    const { battle, input } = setup();
    battle.unit('t2').attrs.hp = 500;
    const choose = () => automaticCommands(
      battle.state, 's', input.skills ?? [], id => battle.queryCommands(id),
      { statusDefs: input.statusDefs, strategies: { s: { version: 1, fallback: 'utility',
        rules: [{ conditions: [], target: 'best', action: { type: 'skill', skillId: Skill.Sweep } }],
      } } },
    )[0].command;
    expect(choose()).toMatchObject(cast(Skill.Sweep, 't2'));
    Object.assign(battle.unit('t2').attrs, { hp: 2000, maxHp: 20000, physicalDef: 9999, dodge: 9999 });
    expect(choose()).toMatchObject(cast(Skill.Sweep, 't2'));
  });

  it('默认策略选择击破主目标，主动支付只用护盾', () => {
    const { battle, input } = setup(Path.Law, 120, { 7: 2 });
    battle.unit('t2').attrs.hp = 500;
    const choose = () => automaticCommands(
      battle.state, 's', input.skills ?? [], id => battle.queryCommands(id),
      { statusDefs: input.statusDefs, strategies: { s: defaultAutoStrategy(Path.Law) } },
    )[0].command;
    expect(choose()).toMatchObject(cast(Skill.Sweep, 't2'));
    round(battle, { s: cast(Skill.DivineGuardian) });
    const command = choose();
    expect(command).toMatchObject(cast(Skill.Tribulation, 't2'));
    round(battle, { s: command });
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'barrierChanged', unitId: 's', reason: 'consumed' }));
    expect(battle.unit('s').attrs.hp).toBe(5000);
  });
});
