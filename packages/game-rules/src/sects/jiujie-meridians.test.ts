import { storeMemory } from '@daoyou/combat-core/memory';
import { barrierRounds, barriersOf, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { Command, CreateBattleInput, SkillDef, Unit } from '@daoyou/combat-core/types';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { compileJiujieCombat, compileJiujiePaths, loadJiujieCombat, loadJiujiePaths, loadSectSkillLearning,
  SECTS_JIUJIE_COMBAT_DATA, SECTS_JIUJIE_PATHS_DATA, SECTS_SKILL_LEARNING_DATA, SECTS_WUXIANG_COMBAT_DATA,
} from '@daoyou/game-content/authoring/sects';
import { JIUJIE_V6_DEFINITION as definition, JIUJIE_PATH_ID as Path, JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status } from '@daoyou/game-content/sects/jiujie';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { automaticCommands } from '../combat/auto.js';
import { estimateJiujieAttack } from '../combat/auto-jiujie.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';
import { withCombatV6SkillPreviews } from '../combat/skill-previews.js';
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
const receiveShield = 'test.receive_shield';

const skills: SkillDef[] = [
  { id: physicalHit, name: '物理', tags: ['physical'], targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'physical', coeff: 1, power: 100 }] },
  { id: spellHit, name: '法术', tags: ['spell'], targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'spell', coeff: 1, power: 500, targeting: { side: 'enemy' } }] },
  { id: fixedHit, name: '固定', tags: ['spell'], targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'fixed', power: 2000 }] },
  { id: applySealId, name: '双封', tags: ['seal'], targeting: { side: 'enemy' }, effects: [{ type: 'applyStatus', statusId: sealId, duration: 3, hit: 'seal' }] },
  { id: art, name: '器诀', tags: ['art'], targeting: { side: 'self' }, effects: [] },
  { id: setShield, name: '护体', tags: ['support'], targeting: { side: 'self' }, effects: [] },
];
const attrs = {
  hp: 5000, maxHp: 5000, mp: 2000, maxMp: 2000, speed: 100,
  physicalAtk: 1000, physicalDef: 500, magicAtk: 500, magicDef: 400,
  critRate: 0, spellCritRate: 0, physicalFuryRate: 0,
};

function setup(pathId: string = Path.Law, level = 120, nodes: Record<number, number> = {}, authored = definition) {
  const path = authored.paths.find(path => path.id === pathId)!;
  const progress = createEmptySectCombatProgressV6('jiujie', path.id,
    Object.fromEntries(authored.methods.map(method => [method.id, level])));
  const depth = Math.max(0, ...Object.keys(nodes).map(Number));
  progress.meridianDepth = depth;
  progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds =
    Array.from({ length: depth }, (_, index) => path.nodes.find(node =>
      node.layer === index + 1 && node.slot === (nodes[index + 1] ?? 2))!.id);
  const compiled = compileSectDefinitionV6({ definition: authored, progress, characterLevel: 180 });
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
        skillOverrides: p.skillOverrides, resources: [...p.resources, { id: rage, name: '战意', current: 150, max: 150 }] },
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
const marked = (unit: Unit, owner: string) => statusesOf(unit).some(status => status.id === Status.Electric && status.sourceId === owner);
function damage(battle: Battle, source = 's') {
  return battle.log().flatMap(event => event.type === 'damage' && event.sourceId === source ? [event.amount] : []);
}
function round(battle: Battle, commands: Record<string, Command> = {}) {
  for (const [id, command] of Object.entries(commands)) battle.submit(id, command);
  battle.lockAndResolve();
}

function recordReplay(input: CreateBattleInput, initial: Battle) {
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  let battle = initial;
  const start = battle.log().length;
  const timeline = startReplayTimeline(battle.state, input.statusDefs, start - 1);
  return {
    get battle() { return battle; },
    play(commands: Record<string, Command>) {
      for (const [id, command] of Object.entries(commands)) battle.submit(id, command);
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      battle = restoreBattle(input, JSON.parse(JSON.stringify(battle.snapshot())), [...battle.log()]);
    },
    summary() {
      const snapshot = battle.snapshot();
      const units = snapshot.units.map(unit => {
        // Both meridian paths now grant the same passive. Compare their original
        // build identifiers while retaining the actual combat state and events.
        const legacyId = unit.tags.includes('sect.jiujie.law') ? 'jiujie.passive.mobile.law.4.2' : 'jiujie.passive.mobile.thunder.4.2';
        const passiveId = (id: string) => id === 'jiujie.passive.mobile.suxing' ? legacyId : id;
        return { ...unit, skillOverrides: {}, passives: unit.passives.map(passiveId),
          skillLevels: Object.fromEntries(Object.entries(unit.skillLevels).map(([id, level]) => [passiveId(id), level])) };
      });
      return {
        state: hash({ ...snapshot, units }),
        events: hash(battle.log().slice(start)),
        replay: hash({ frames: timeline.frames, final: replaySeeker(timeline)(timeline.frames.length) }),
      };
    },
  };
}

describe('九劫天宫手游化', () => {
  it('只改天罡护体时长和飞霆倍率，同步战斗、预览和托管', () => {
    function configured(wardDuration: number, secondaryFactor: number) {
      const raw = structuredClone(SECTS_JIUJIE_COMBAT_DATA);
      const ward = raw.skills.find(skill => skill.id === Skill.DivineGuardian)!;
      Reflect.set(ward.effects[0], 'duration', wardDuration);
      const sweep = raw.skills.find(skill => skill.id === Skill.Sweep)!;
      const group = sweep.effects[0];
      if (!('snapshots' in group) || !group.snapshots) throw new Error('飞霆目标组缺少快照');
      Reflect.set(group.snapshots, 'secondaryFactor', secondaryFactor);
      const combat = compileJiujieCombat(loadJiujieCombat(raw));
      return { ...definition, ...combat };
    }
    function run(authored: typeof definition) {
      const { input, battle } = setup(Path.Law, 120, {}, authored);
      const picked = [battle.unit('t0'), battle.unit('t1'), battle.unit('t2')];
      const defs = new Map(input.statusDefs?.map(status => [status.id, status]));
      const sweep = input.skills.find(skill => skill.id === Skill.Sweep)!;
      const estimated = estimateJiujieAttack(battle.unit('s'), Skill.Sweep, picked, defs, false, sweep).map(hit => hit.hpDamage);
      const previews = withCombatV6SkillPreviews(battle.state, input.skills, input.statusDefs!, battle.queryCommands('s')).skillPreviews;
      const trace = recordReplay(input, battle);
      trace.play({ s: cast(Skill.Sweep, 't0'), a: { type: 'defend' }, t0: { type: 'defend' }, t1: { type: 'defend' }, t2: { type: 'defend' } });
      trace.play({ s: cast(Skill.DivineGuardian, 's') });

      const wardState = createBattle({ ...input, units: input.units.filter(unit => unit.side === 0 || unit.id === 't0') });
      wardState.state.round = 2;
      const actor = wardState.unit('s');
      actor.attrs.hp = 2500;
      actor.attrs.physicalAtk = 1280;
      storeMemory(actor, 'spellAttackedRound', 1, 1, 2, 't0');
      const planned = automaticCommands(wardState.state, actor.id, input.skills, id => wardState.queryCommands(id),
        { statusDefs: input.statusDefs, strategies: { [actor.id]: defaultAutoStrategy(Path.Law) } })[0].command;
      return { battle: trace.battle, estimated, previews, planned, trace: trace.summary() };
    }
    const original = run(configured(3, 0.75));
    const authored = configured(6, 0.42);
    const changed = run(authored);
    expect(original.previews?.[Skill.DivineGuardian].effects[0]).toContain('3 回合');
    expect(changed.previews?.[Skill.DivineGuardian].effects[0]).toContain('6 回合');
    expect(changed.previews?.[Skill.Sweep].effects[0]).toContain('100%／42%／50%');
    expect(changed.estimated[1]).toBeLessThan(original.estimated[1]);
    expect(damage(changed.battle)[1]).toBeLessThan(damage(original.battle)[1]);
    expect(damage(changed.battle)[0]).toBe(damage(original.battle)[0]);
    expect(damage(changed.battle)[2]).toBe(damage(original.battle)[2]);
    expect(changed.battle.log()).toContainEqual(expect.objectContaining({ type: 'statusApplied', statusId: Status.Ward, duration: 6 }));
    const wardRounds = (battle: Battle) => {
      const owner = battle.unit('s');
      return barrierRounds(owner, barriersOf(owner).find(barrier => barrier.id === Status.Ward)!);
    };
    expect(wardRounds(changed.battle)).toBe(wardRounds(original.battle) + 3);
    expect(original.planned).toMatchObject({ skillId: Skill.ThunderSlash });
    expect(changed.planned).toMatchObject({ skillId: Skill.DivineGuardian });
    expect(run(authored).trace).toEqual(changed.trace);
  });

  it('以 JSON 将无相队列装入九劫，逐轮核对三色队列、溢出战报与续载回放', () => {
    const queueId = 'jiujie.queue.mind';
    const passiveId = 'jiujie.passive.queue_practice';
    const appendId = 'jiujie.skill.queue_practice';
    const spendId = 'jiujie.skill.queue_release';
    const skill = (id: string, targeting: SkillDef['targeting'], effects: unknown[]) =>
      ({ id, school: 'jiujie', name: id, description: '队列配置验收', tags: ['support'], costMp: 0, targeting, effects });
    const sourceQueue = SECTS_WUXIANG_COMBAT_DATA.skills.find(entry => entry.resourceQueues)?.resourceQueues?.[0];
    const inherited = JSON.parse(JSON.stringify(sourceQueue)
      .replaceAll('wuxiang.resource.', 'jiujie.resource.').replaceAll('wuxiang.overflow', 'jiujie.queue.overflow'));
    const colors = ['still', 'fierce', 'spark'].map(color => 'jiujie.resource.' + color);
    const resources = colors.map(id => ({ id, name: id, current: 0, max: 3 }));
    const passive = { ...skill(passiveId, { side: 'self' }, []), tags: ['passive'],
      resourceQueues: [{ ...inherited, id: queueId, capacity: 'if(round == 1, 3, 2)', resourceIds: colors }],
      hooks: [{ on: 'onRoundStart', aim: 'self', effects: [{ type: 'modifyResourceQueue', queueId, operation: 'resize' }] }],
    };
    const append = skill(appendId, { side: 'enemy' }, [colors[0], colors[1], colors[2], colors[1]].map(resourceId =>
      ({ type: 'modifyResourceQueue', queueId, operation: 'append', resourceId, overflow: 'ejectOldest' })));
    const spend = skill(spendId, { side: 'self' }, [
      { type: 'modifyResourceQueue', queueId, operation: 'consumeColor', resourceId: colors[1] },
      { type: 'modifyResourceQueue', queueId, operation: 'dropOldest', chance: { branchId: 'jiujie.queue.drop', rate: 1 } },
      { type: 'applyStatus', statusId: 'bailu.status.focus', duration: 2, delivery: 'attached' },
    ]);
    const learned = { sourceMethodId: definition.methods[0].id, unlockMethodLevel: 1 };
    const learning = loadSectSkillLearning({ ...SECTS_SKILL_LEARNING_DATA,
      skills: { ...SECTS_SKILL_LEARNING_DATA.skills, [passiveId]: learned, [appendId]: learned, [spendId]: learned } });
    const raw = { ...SECTS_JIUJIE_COMBAT_DATA, resources,
      skills: [...SECTS_JIUJIE_COMBAT_DATA.skills, passive, append, spend] };
    const combat = compileJiujieCombat(loadJiujieCombat(raw, learning), learning);
    const paths = compileJiujiePaths(loadJiujiePaths({ ...SECTS_JIUJIE_PATHS_DATA,
      paths: SECTS_JIUJIE_PATHS_DATA.paths.map(path => ({ ...path, resources: colors,
        nodes: path.nodes.map(node => node.layer === 1 && node.slot === 2
          ? { ...node, passives: [...node.passives ?? [], passiveId], grantSkills: [appendId, spendId] } : node) })),
    }, combat, learning), combat, learning);
    const authored = { ...definition, skills: combat.baseSkills, statuses: combat.statuses, paths };
    const base = setup(Path.Law, 120, {}, authored).p;
    expect(base.passiveSkillIds).not.toContain(passiveId);
    expect(base.activeSkillIds).not.toContain(appendId);
    expect(() => setup(Path.Law, 120, {}, { ...authored, skills: [...authored.skills, combat.skill(appendId)] }))
      .toThrow(/构筑未提供队列 jiujie\.queue\.mind.*skills\.jiujie\.skill\.queue_practice\.effects\.0\.queueId/);
    const { input, p } = setup(Path.Law, 120, { 1: 2 }, authored);
    expect(p.passiveSkillIds).toContain(passiveId);
    expect(p.resources.map(resource => resource.id)).toEqual(colors);
    expect(p.statusDefs.find(status => status.id === 'bailu.status.focus')?.school).toBe('bailu');
    const run = (resume: boolean) => {
      let battle = createBattle(input);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const command of [cast(appendId, 't0'), cast(spendId, 's')]) {
        for (const unit of battle.state.units) battle.submit(unit.id, unit.id === 's' ? command : { type: 'defend' });
        const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
        battle.lockAndResolve(trace.capture);
        trace.finish(battle.snapshot(), battle.log().length - 1);
        if (resume) battle = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
      }
      const combatEvents = battle.log().flatMap(event => {
        if (event.type === 'resourceChanged' && colors.includes(event.resourceId)) return [[event.resourceId, event.after]];
        if (event.type === 'mechanicTriggered' && event.mechanicId === 'jiujie.queue.overflow') return [[event.mechanicId, event.targetId]];
        if (event.type === 'damage' && event.sourceId === 's') return [[event.type, event.targetId]];
        if (event.type === 'chanceResolved' && event.branchId === 'jiujie.queue.drop') return [[event.branchId, event.success]];
        return [];
      });
      expect(combatEvents).toEqual([
        [colors[0], 1], [colors[1], 1], [colors[2], 1], [colors[0], 0], [colors[1], 2],
        ['jiujie.queue.overflow', 't1'], ['damage', 't1'], [colors[1], 1], [colors[1], 0],
        ['jiujie.queue.drop', true], [colors[2], 0],
      ]);
      expect(statusesOf(battle.unit('s')).some(status => status.id === 'bailu.status.focus')).toBe(true);
      return { state: battle.snapshot(), events: battle.log(), frames: timeline.frames, replay: replaySeeker(timeline)(timeline.frames.length) };
    };
    expect(run(true)).toEqual(run(false));
  });

  it('固定种子保留电芒刷新、收印驱散、铺印及护盾与渡劫代价的有序回放', () => {
    const scenarios = [
      { name: '独立电芒和刷新', skill: Skill.Thunderstorm, nodes: { 1: 2, 2: 1, 6: 3 } },
      { name: '消耗自身电芒和返还法力', skill: Skill.Absorb, nodes: { 5: 2, 6: 2 } },
      { name: '击倒后的铺印', skill: Skill.Absorb, nodes: { 7: 2 } },
      { name: '仅有异源电芒', skill: Skill.Absorb, nodes: {} },
      { name: '首次护盾和刷新', skill: Skill.DivineGuardian, nodes: { 3: 3 } },
      { name: '消耗护盾转化战意', skill: Skill.Tribulation, nodes: { 4: 3 } },
      { name: '支付气血且全额吸收仍可铺印', skill: Skill.Tribulation, nodes: { 4: 1 } },
    ] as const;
    const actual = scenarios.map(({ name, skill, nodes }, index) => {
      const { input } = setup(Path.Thunder, 120, nodes);
      input.seed = 721 + index;
      input.units.push({ ...input.units[4], id: 't3', slot: 3 });
      const battle = createBattle(input);
      if (skill === Skill.Thunderstorm || skill === Skill.Absorb) {
        battle.applyStatus('t0', ordinaryBuff, 4);
        battle.applyStatus('t0', Status.Electric, 3, 't1');
        if (index !== 3) battle.applyStatus('t0', Status.Electric, 2, 's');
      }
      if (index === 2) battle.unit('t0').attrs.hp = 300;
      if (index === 6) placeBarrierInstance(battle.unit('t0'), {
        id: 'test.shield', kind: 'test.shield', sourceId: 't0', name: '测试盾',
        current: 2500, remainingRounds: 3, appliedRound: 1,
      });
      const replay = recordReplay(input, battle);
      const play = (command: Command) => replay.play({ s: command });
      if (skill === Skill.DivineGuardian || index === 5) play(cast(Skill.DivineGuardian));
      play(cast(skill, ...(skill === Skill.DivineGuardian ? [] : ['t0'])));
      if (skill === Skill.Thunderstorm) play(cast(skill, 't1'));
      return { name, ...replay.summary() };
    });
    expect(actual).toMatchInlineSnapshot(`
      [
        {
          "events": "8255bbaf09eb43430abfb990c747dfce8b5859a1c258bf03e88cdedd98dbbebe",
          "name": "独立电芒和刷新",
          "replay": "f5c1a2c1c08db42d0855c9f1fbfadbed22bb4bf26f34b334c7a6adf56a8992be",
          "state": "b4844488dcfdab921ab83e5eadacc9d1c9730961f337506a98fda135be0e7e03",
        },
        {
          "events": "edcba43482c0610b319698eb687290432c5f1922f6db53bfa18e925678de7ac5",
          "name": "消耗自身电芒和返还法力",
          "replay": "bde375a41f7c9e9368d6f4a0148724ce3a8144e0468e230217eb75130de54511",
          "state": "c38b1c74bc981f057255161a675f5dcdd874334ecd8c0e5f7ec91fdb0ed721d6",
        },
        {
          "events": "1b8ad67163b74c9d903d0634d417aa52b304b7e362654178b51a0136165ee525",
          "name": "击倒后的铺印",
          "replay": "088786922c2f97911eaa927f20a5187b97e51ecbe5c1ef62af3f922f892c4c49",
          "state": "0d611168fdb89c6c43fcc71fa35b27de80f9b1d6f2e458364ac4adde3e584716",
        },
        {
          "events": "8db438974b710fb70108800d654d0a86fb028226498cda28eb3d6923ce57e9c3",
          "name": "仅有异源电芒",
          "replay": "5b170a637a0626ec67d7a825d89b6006bf09d7c820d1cdd1f5ac1d4c23729454",
          "state": "009b0f5901ee84f0cb72c03803338243616b2d670ed7dd515fae88b71579e6b4",
        },
        {
          "events": "37a664097e43ec45d6905308236df3ff7f844cbd400250d13afd3ef6a8a18db2",
          "name": "首次护盾和刷新",
          "replay": "527faf8355963fe3957740d8b26f727ec1cc956809b4d7febff9d04e7539601c",
          "state": "8e05ae8d639d3ff0d67365243ffb14363f9f8e6a9a6a8518958c85b057ea14e1",
        },
        {
          "events": "8c6d21c0aec6ce7e503e0277316717bc77ea818851b6e66b70d4737a86586048",
          "name": "消耗护盾转化战意",
          "replay": "08cf0d7dd4f554249bd63cd03d3f14e4d5685d7582919aa486fd30de6c7030f2",
          "state": "198741fedc9bf52beb469cabae87767996a3821bb685b5169dbaff7403674793",
        },
        {
          "events": "d365bfb43ff1991b17fef29cacb2d764e51369b486e314b9878f0f246722f56d",
          "name": "支付气血且全额吸收仍可铺印",
          "replay": "722120c81c22024ae9ae062aed8a3d292ad6ca17324411f5efcb4f394e4c1a3b",
          "state": "bc5ff0ed81eaf85677db15f6e674f3c9b0704f19fa77bc545efc6bea8dedb0d0",
        },
      ]
    `);
  });

  it('固定种子保留飞霆击破补位和天雷斩追击、暴击及战意', () => {
    const cases = [
      { name: '切招后击破并强化副目标', nodes: { 1: 1, 2: 1, 3: 1, 5: 1, 6: 1 }, skill: Skill.Sweep, retarget: false },
      { name: '临时首目标击倒', nodes: { 1: 1, 2: 1, 3: 2, 5: 1, 6: 1 }, skill: Skill.Sweep, retarget: true },
      { name: '单点暴击、连续忽防与回战意', nodes: { 1: 2, 2: 1, 3: 3, 5: 3, 6: 3 }, skill: Skill.ThunderSlash, retarget: false },
    ] as const;
    const actual = cases.map(({ name, nodes, skill, retarget }, index) => {
      const { input } = setup(Path.Law, 120, nodes);
      input.seed = 814 + index;
      input.units.push({ ...input.units[4], id: 't3', slot: 3, kind: 'pet' });
      if (skill === Skill.ThunderSlash) input.units[2].kind = 'player';
      const battle = createBattle(input);
      battle.unit('s').attrs.speed = 150;
      battle.unit('s').resources[0].current = 20;
      battle.unit('s').attrs.critRate = skill === Skill.ThunderSlash ? 1 : 0;
      battle.unit('t0').attrs.hp = skill === Skill.ThunderSlash ? 2200 : 400;
      if (retarget) {
        battle.unit('a').skills.push(fixedHit);
        battle.unit('a').attrs.speed = 200;
        battle.unit('t1').attrs.hp = 500;
      }
      const replay = recordReplay(input, battle);
      replay.play({ s: cast(skill === Skill.Sweep ? Skill.ThunderSlash : Skill.Sweep, 't2') });
      replay.play({ s: cast(skill, 't0'), ...(retarget ? { a: cast(fixedHit, 't0') } : {}) });
      if (skill === Skill.ThunderSlash) replay.play({ s: cast(skill, 't0') });
      return { name, ...replay.summary() };
    });
    expect(actual).toMatchInlineSnapshot(`
      [
        {
          "events": "9366ff8436a9e8d6a6af31ebffa138e64f6a7924b6384038d6ad9fb7447c57fc",
          "name": "切招后击破并强化副目标",
          "replay": "f975bb79e8a6c9c114f304f2e0a29cf8229c435f57e1d2f49f0e0e5736c619be",
          "state": "c5acadd320dc45698b42061e56154e044241b9783265a16c5282bbb85d927290",
        },
        {
          "events": "ae465d0acc53287e3f93a0df0792d1cd814fcae68df489cb8976e7415ab57e39",
          "name": "临时首目标击倒",
          "replay": "8e15119a5102a0f2c26422f4f4bec4104fa9af0d5f250fff99e112152f76efcd",
          "state": "cd610858dc3f28a9988a73a5b034d5d48b494d83452813e7ee5ccb699ca20006",
        },
        {
          "events": "7f2efb07e8f0da02cb58c1e35456266d0f0528cedff18a4caaf5694d7dd581d6",
          "name": "单点暴击、连续忽防与回战意",
          "replay": "5f1e537102d739ea999883164b06b639a1d2e35eeaf1e43891e6c2446dd954d1",
          "state": "eaeb7d9ac82b415056d89b622285d37b0c22497e42fccd67f9f52a55c0959d6e",
        },
      ]
    `);
  });

  it('固定种子保留器诀互不加成、苏醒净化与灵兽感应的事件和回放', () => {
    const cases = [
      { name: '余韵和普通双封优先净化', path: Path.Law, nodes: { 2: 2, 4: 2 } },
      { name: '摧灵斩按常规伤害结算', path: Path.Law, nodes: { 2: 3 } },
      { name: '同回合仅首只灵兽获得感应', path: Path.Thunder, nodes: { 4: 2, 5: 1 } },
    ] as const;
    const cuiling = 'dao_equipment.skill.cuiling';
    const thunder = 'beast.thunder';
    const actual = cases.map(({ name, path, nodes }, index) => {
      const { input } = setup(path, 120, nodes);
      input.seed = 831 + index;
      input.skills!.push({ ...skills[0], id: cuiling, name: '摧灵斩', tags: ['art', 'physical'] },
        { ...skills[1], id: thunder, name: '奔雷术' });
      input.units[0].skills!.push(cuiling);
      for (const [id, speed] of [['p0', 159], ['p1', 158]] as const) input.units.push({
        id, name: id, side: 0, kind: 'pet', ownerId: 's', attrs: { ...attrs, speed }, skills: [thunder, art],
      });
      const battle = createBattle(input);
      if (index === 0) {
        battle.applyStatus('s', sealId, 4, 't0');
        battle.applyStatus('s', specialSealId, 4, 't0');
      }
      const replay = recordReplay(input, battle);
      if (index === 0) {
        replay.play({ t0: cast(fixedHit, 's') });
        replay.play({ s: cast(cuiling, 't0') });
        replay.play({ s: cast(Skill.ThunderSlash, 't0') });
      } else if (index === 1) {
        replay.play({ s: cast(cuiling, 't0') });
      } else {
        replay.play({ p0: cast(thunder, 't0'), p1: cast(thunder, 't0') });
        replay.play({ p1: cast(thunder, 't0') });
      }
      return { name, ...replay.summary() };
    });
    expect(actual).toMatchInlineSnapshot(`
      [
        {
          "events": "633f025d69ae3a5dd3f272d7bf1c1a945535ba1e46b418887764b1b6eee4a7e7",
          "name": "余韵和普通双封优先净化",
          "replay": "eda2e6fba83d3cf576b8980894b8cfaaa3c7f08dd381c1b7fd2cd0710e742e1e",
          "state": "37592fe45a06486dd785494caaf78a4200213facbc4620fdde495a16939d9991",
        },
        {
          "events": "764f27bafafb5bfb1d8e021cdd9bc698caed4f7cc2a664bec12a8a2afac867b6",
          "name": "摧灵斩按常规伤害结算",
          "replay": "a7f5cf61ddb3ee329870c03a2f26ec849f9d260a96673c149558aceff134a80b",
          "state": "f7c43c6696abe4b52c1a01710883a671e64fe78401db5564055b314e11468a05",
        },
        {
          "events": "827010dd7929046bc6ccd66f5529548426c043ad0130fa016ab27f9f5c2c6749",
          "name": "同回合仅首只灵兽获得感应",
          "replay": "70a32a1e2497a9f7066f494218ac33959a2a210478bb90bc08aee02d993911ef",
          "state": "770bc41455dec0edf8fc2230f3e49aa015a71422e03f0e05f01970189e69120b",
        },
      ]
    `);
  });

  it.each(Object.values(Path))('%s 共用七个主动，六卷分别提供技能与面板成长', (path) => {
    expect(setup(path, 1).p.activeSkillIds).toHaveLength(4);
    expect(setup(path, 19).p.activeSkillIds).not.toContain(Skill.Absorb);
    expect(setup(path, 20).p.activeSkillIds).toContain(Skill.Absorb);
    expect(setup(path, 34).p.activeSkillIds).not.toContain(Skill.FiveThunder);
    expect(setup(path, 35).p.activeSkillIds).toContain(Skill.FiveThunder);
    expect(setup(path, 59).p.activeSkillIds).not.toContain(Skill.Tribulation);
    const { p } = setup(path, 180);
    expect(p.activeSkillIds.toSorted()).toEqual(Object.values(Skill).toSorted());
    expect(p.activeSkillIds).toHaveLength(7);
    expect(p.resources).toEqual([]);
    expect(Object.fromEntries(p.panel.map(row => [row.attr, row.value]))).toMatchObject({
      physicalAtk: 270, physicalDef: 72, magicAtk: 207, magicDef: 108, maxHp: 270, speed: 63,
    });
    expect(p.panel.some(row => row.attr === 'sealHit')).toBe(false);
    expect(p.panel.filter(row => row.attr === 'sealResist').map(row => row.value)).toEqual([54, 18]);
  });

  it.each([[Path.Law, 835], [Path.Thunder, 809]] as const)('%s 的天雷斩由流派决定穿透，不在 30 级进阶', (path, amount) => {
    for (const level of [29, 30, 120]) {
      const { p, battle, input } = setup(path, level);
      expect(p.skills.find(skill => skill.id === Skill.ThunderSlash)?.name).toBe('天雷斩');
      const previews = withCombatV6SkillPreviews(battle.state, input.skills ?? [], input.statusDefs ?? [], battle.queryCommands('s'));
      expect(previews.skillPreviews?.[Skill.ThunderSlash]?.effects).toEqual([
        `忽视 ${path === Path.Law ? 10 : 6}% 物防，心法附伤 +${level}。`,
      ]);
      round(battle, { s: cast(Skill.ThunderSlash, 't0') });
      expect(damage(battle)).toEqual([amount - (120 - level)]);
    }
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
    expect(statusesOf(battle.unit('t0')).some(status => status.id === ordinaryBuff)).toBe(false);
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

  it.each([500, 5000])('霹雳终点对气血 %i 的首敌强化首击，副目标固定按九成和六成结算', hp => {
    const { battle } = setup(Path.Law, 120, { 7: 2 });
    battle.unit('t0').attrs.hp = hp;
    round(battle, { s: cast(Skill.Tribulation, 't0') });
    expect(damage(battle)).toEqual([1430, 693, 462]);
    expect(battle.unit('s').attrs.hp).toBe(4500);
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
    expect(barriersOf(battle.unit('s'))[0].current).toBe(1080);
    round(battle, { t0: cast(physicalHit, 's'), t1: cast(fixedHit, 's'), t2: cast(spellHit, 's') });
    expect(barriersOf(battle.unit('s'))[0].current).toBe(480);
    expect(battle.unit('s').attrs.hp).toBe(2250);
    round(battle);
    expect(barriersOf(battle.unit('s'))).toEqual([]);
  });

  it('渡劫锁定后，破盾即取消且保留原有战意与血费，快照恢复保持锁定', () => {
    const { battle, input } = setup();
    round(battle, { s: cast(Skill.DivineGuardian) });
    expect(quote(battle, Skill.Tribulation).costs).toMatchObject({ hp: 0, barrier: { id: Status.Ward } });
    battle.submit('s', cast(Skill.Tribulation, 't0'));
    const restored = restoreBattle(input, battle.snapshot(), [...battle.log()]);
    barriersOf(restored.unit('s'))[0].current = 20;
    const resolve = (b: Battle) => {
      round(b, { t0: cast(spellHit, 's') });
      expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 's', reason: 'barrier-cost-lost' }));
      expect(b.log()).not.toContainEqual(expect.objectContaining({ type: 'hpCost', unitId: 's' }));
      expect(b.unit('s').resources.find(resource => resource.id === rage)?.current).toBe(150);
      expect(damage(b)).toEqual([]);
    };
    resolve(restored);
  });

  it.each([false, true])('气势的渡劫报价为 115 战意，支付护盾 %s', shield => {
    const { battle } = setup(Path.Law, 120, { 6: 2 });
    const source = battle.unit('s');
    const meter = source.resources.find(resource => resource.id === rage)!;
    if (shield) round(battle, { s: cast(Skill.DivineGuardian) });
    source.attrs.hp = 501;
    meter.current = 114;
    expect(quote(battle, Skill.Tribulation)).toMatchObject({
      canExecuteNow: false, costs: { hp: shield ? 0 : 500, resources: [{ resourceId: rage, amount: 115 }] },
    });
    meter.current = 115;
    source.attrs.hp = 500;
    expect(quote(battle, Skill.Tribulation).canExecuteNow).toBe(shield);
    source.attrs.hp = 501;
    expect(quote(battle, Skill.Tribulation).canExecuteNow).toBe(true);
    round(battle, { s: cast(Skill.Tribulation, 't0') });
    expect(source.attrs.hp).toBe(shield ? 501 : 1);
    expect(meter.current).toBe(0);
    expect(quote(battle, Skill.Tribulation).costs.hp).toBe(500);
  });

  it('渡劫依下令时气血报价，晚到护体保留，踏雷伤害为法术', () => {
    const { input } = setup(Path.Thunder);
    input.skills.push({
      id: receiveShield, name: '护体结算', tags: ['passive'], targeting: { side: 'self' }, effects: [],
      hooks: [{ on: 'beforeSkillEffects', sourceIsEnemy: true, aim: 'self', when: { skillIds: [setShield] }, effects: [
        { type: 'applyStatus', statusId: Status.Ward, duration: 3, applicationLevel: 0, delivery: 'attached' },
        { type: 'applyBarrier', id: Status.Ward, kind: Status.Ward, name: '天罡护体', power: 1080, duration: 3,
          fixedBase: true, linkedStatusId: Status.Ward, damageKinds: ['spell'] },
      ] }],
    });
    input.units[0].passives = [...input.units[0].passives ?? [], receiveShield];
    const battle = createBattle(input);
    expect(quote(battle, Skill.Tribulation).costs.hp).toBe(500);
    battle.submit('s', cast(Skill.Tribulation, 't0'));
    round(battle, { t1: cast(setShield) });
    expect(battle.unit('s').attrs.hp).toBe(4500);
    expect(barriersOf(battle.unit('s'))[0].current).toBe(1080);
    expect(battle.unit('s').resources.find(resource => resource.id === rage)?.current).toBe(20);
    expect(damage(battle)).toEqual([673, 505, 421]);
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'damage', kind: 'spell', sourceId: 's' }));
  });

  it('驱散优先相同且同回合施加时，保留实际施加顺序', () => {
    const { input } = setup(Path.Thunder);
    input.statusDefs!.push(
      { id: 'test.aaa_buff', kind: 'test.aaa_buff', name: '后施增益', category: 'buff' },
    );
    const battle = createBattle(input);
    battle.applyStatus('t0', ordinaryBuff, 5);
    battle.applyStatus('t0', 'test.aaa_buff', 5);
    battle.applyStatus('t0', Status.Electric, 3, 's');
    round(battle, { s: cast(Skill.Absorb, 't0') });
    expect(statusesOf(battle.unit('t0')).map(status => status.id)).toEqual(['test.aaa_buff']);
  });

  it('雷霆汹涌对护盾全吸收但确认命中的存活目标仍铺电芒', () => {
    const { battle } = setup(Path.Thunder, 120, { 4: 1 });
    placeBarrierInstance(battle.unit('t0'), {
      id: 'test.shield', kind: 'test.shield', sourceId: 't0', name: '测试盾',
      current: 2500, remainingRounds: 3, appliedRound: 1,
    });
    round(battle, { s: cast(Skill.Tribulation, 't0') });
    expect(battle.unit('t0').attrs.hp).toBe(5000);
    expect(barriersOf(battle.unit('t0'))[0].current).toBe(1827);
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
    expect(damage(battle)).toEqual([809, 631, 462]);
    expect(battle.unit('s').attrs.mp).toBe(1890);
  });

  it('苏醒只用敌方实际掉血判断，优先解普通双封并保留禁复活', () => {
    const { battle } = setup(Path.Law, 120, { 4: 2 });
    battle.applyStatus('s', sealId, 4, 't0');
    battle.applyStatus('s', specialSealId, 4, 't0');
    round(battle, { t0: cast(fixedHit, 's') });
    expect(statusesOf(battle.unit('s')).map(s => s.id)).toEqual([specialSealId]);
    expect(battle.log()).toContainEqual(expect.objectContaining({ mechanicId: 'jiujie.suxing' }));
    battle.applyStatus('s', sealId, 4, 't0');
    round(battle, { t0: cast(fixedHit, 's') });
    expect(statusesOf(battle.unit('s')).map(s => s.id)).toContain(sealId);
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

  it('默认飞霆择可击倒的原主目标，已有护盾时才用足以增加收益的渡劫', () => {
    const { battle, input } = setup(Path.Law, 120, { 7: 2 });
    battle.unit('t2').attrs.hp = 500;
    const choose = () => automaticCommands(
      battle.state, 's', input.skills ?? [], id => battle.queryCommands(id),
      { statusDefs: input.statusDefs, strategies: { s: defaultAutoStrategy(Path.Law) } },
    )[0].command;
    expect(choose()).toMatchObject(cast(Skill.Sweep, 't2'));
    round(battle, { s: cast(Skill.DivineGuardian) });
    battle.unit('t0').flags.benched = true;
    battle.unit('t1').flags.benched = true;
    expect(choose()).toMatchObject(cast(Skill.ThunderSlash, 't2'));
    battle.unit('t2').attrs.hp = 5000;
    const command = choose();
    expect(command).toMatchObject(cast(Skill.Tribulation, 't2'));
    round(battle, { s: command });
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'barrierChanged', unitId: 's', reason: 'consumed' }));
    expect(battle.unit('s').attrs.hp).toBe(5000);
  });

  it.each([[1, 5000, [770]], [2, 5000, [857, 669]], [3, 5000, [857, 669, 489]],
    [3, 500, [857, 693, 693]]] as const)('群攻路线锁定 %i 名目标，首目标气血 %i', (count, hp, expected) => {
    const { battle, input } = setup(Path.Law, 120, { 1: 1, 3: 1, 4: 1, 5: 1, 6: 1 });
    const targets = Array.from({ length: count }, (_, index) => battle.unit('t' + index));
    for (let index = count; index < 3; index++) battle.unit('t' + index).flags.benched = true;
    targets[0].attrs.hp = hp;
    const statuses = new Map(input.statusDefs?.map(status => [status.id, status]));
    const definitions = new Map(input.skills?.map(skill => [skill.id, skill]));
    const estimated = estimateJiujieAttack(battle.unit('s'), Skill.Sweep, targets, statuses, false,
      definitions.get(Skill.Sweep), 1, definitions);
    expect(estimated.map(hit => hit.baseDamage)).toEqual(expected);
    const previews = withCombatV6SkillPreviews(battle.state, input.skills!, input.statusDefs!, battle.queryCommands('s'));
    expect(previews.skillPreviews?.[Skill.Sweep].effects.join(' ')).toContain('100%／82%／60%');
    round(battle, { s: cast(Skill.Sweep, 't0') });
    expect(damage(battle)).toEqual(expected);
    expect(battle.unit('s').attrs.mp).toBe(1890);
  });

  it('存雄记录落空的主动施放，切换目标仍可交替，空过中断', () => {
    const { input } = setup(Path.Law, 120, { 2: 1 });
    let hit = false;
    input.ruleset.formulas.physicalHitChance = () => hit ? 1 : 0;
    const battle = createBattle(input);
    round(battle, { s: cast(Skill.Sweep, 't0') });
    expect(damage(battle)).toEqual([]);
    hit = true;
    round(battle, { s: cast(Skill.ThunderSlash, 't1') });
    expect(damage(battle)).toEqual([918]);
    round(battle, { s: cast(Skill.Sweep, 't0') });
    expect(damage(battle)).toEqual([918, 847, 577, 385]);
    round(battle, { s: cast(art) });
    round(battle, { s: cast(Skill.ThunderSlash, 't1') });
    expect(damage(battle).at(-1)).toBe(835);
  });

  it.each([[2500, 885], [2499, 876]])('余韵与激越在目标气血 %i 的边界各自生效', (hp, expected) => {
    const { battle } = setup(Path.Law, 120, { 1: 3, 2: 3 });
    battle.unit('t0').attrs.hp = hp;
    round(battle, { s: cast(Skill.ThunderSlash, 't0') });
    expect(damage(battle)).toEqual([expected]);
  });

  it.each([[1400, 357, 0], [600, 0, 235]])('电掣额外扣盾，护盾为 %i 时不改变入血', (current, wardLeft, hpDamage) => {
    const { battle } = setup(Path.Law, 120, { 3: 2 });
    const target = battle.unit('t0');
    placeBarrierInstance(target, { id: 'test.shield', kind: 'test.shield', sourceId: target.id, name: '普通盾',
      current, remainingRounds: 3, appliedRound: 1 });
    round(battle, { s: cast(Skill.ThunderSlash, target.id) });
    expect(barriersOf(target)[0]?.current ?? 0).toBe(wardLeft);
    expect(target.attrs.hp).toBe(5000 - hpDamage);
  });

  it('电光为天雷斩和飞霆首目标增加 4 个百分点物暴', () => {
    const { battle } = setup(Path.Law, 120, { 3: 3 });
    const chances: number[] = [];
    battle.hooks.on('onCritRoll', event => {
      if (event.source?.id === 's' && event.chance !== undefined) chances.push(event.chance);
    });
    round(battle, { s: cast(Skill.ThunderSlash, 't0') });
    round(battle, { s: cast(Skill.Sweep, 't0') });
    expect(chances).toEqual([0.04, 0.04, 0, 0]);
  });

  it('天劫护体两次均付 80 法力，护盾被渡劫消耗后物伤恢复原值', () => {
    const { battle } = setup(Path.Law, 120, { 4: 3 });
    const source = battle.unit('s');
    expect(quote(battle, Skill.DivineGuardian).costs.mp).toBe(80);
    round(battle, { s: cast(Skill.DivineGuardian) });
    expect(quote(battle, Skill.DivineGuardian).costs.mp).toBe(80);
    round(battle, { t0: cast(physicalHit, 's') });
    expect(damage(battle, 't0')).toEqual([690]);
    expect(barriersOf(source)[0].current).toBe(1080);
    source.attrs.speed = 200;
    round(battle, { s: cast(Skill.Tribulation, 't0'), t0: cast(physicalHit, 's') });
    expect(damage(battle, 't0')).toEqual([690, 750]);
    expect(barriersOf(source)).toEqual([]);
  });

  it('啸傲在原目标实际扣血后回 8 战意，盾全吸收时不回', () => {
    const { battle } = setup(Path.Law, 120, { 5: 3 });
    const meter = battle.unit('s').resources.find(resource => resource.id === rage)!;
    const target = battle.unit('t0');
    meter.current = 30;
    placeBarrierInstance(target, { id: 'test.shield', kind: 'test.shield', sourceId: target.id, name: '普通盾',
      current: 1000, remainingRounds: 3, appliedRound: 1 });
    round(battle, { s: cast(Skill.ThunderSlash, 't0') });
    expect(meter.current).toBe(30);
    round(battle, { s: cast(Skill.ThunderSlash, 't0') });
    expect(meter.current).toBe(38);
  });

  it('踏雷可手动用物理技能，自带默认战术时仍优先铺电芒再收印', () => {
    const { battle, input } = setup(Path.Thunder);
    battle.unit('t1').flags.benched = true;
    battle.unit('t2').flags.benched = true;
    expect(quote(battle, Skill.ThunderSlash).canExecuteNow).toBe(true);
    const choose = () => automaticCommands(
      battle.state, 's', input.skills ?? [], id => battle.queryCommands(id),
      { statusDefs: input.statusDefs, strategies: { s: defaultAutoStrategy(Path.Thunder) } },
    )[0].command;
    expect(choose()).toMatchObject(cast(Skill.Thunderstorm, 't0'));
    round(battle, { s: choose() });
    expect(choose()).toMatchObject(cast(Skill.Absorb, 't0'));
  });
});
