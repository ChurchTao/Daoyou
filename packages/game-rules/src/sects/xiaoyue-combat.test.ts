import { removeStatusInstances, statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { createBattle, effectiveAttrs, isStanding, restoreBattle, SeededRng } from '@daoyou/combat-core';
import type { Command, Unit } from '@daoyou/combat-core/types';
import { XIAOYUE_PATH_ID as PATH, XIAOYUE_SKILL_ID as SKILL, XIAOYUE_STATUS_ID as STATUS,
  XIAOYUE_V6_DEFINITION as definition } from '@daoyou/game-content/sects/xiaoyue';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { automaticCommands } from '../combat/auto.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';
import { cast, playRound, xiaoyueBattle } from './xiaoyue-fixtures.js';

it('固定种子保留啸月轮首、倒地、命中后和行动结束的结算', () => {
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const scenarios = [
    { mode: 'sole', seed: 77, nodes: ['sole_resist'] },
    { mode: 'sole-team', seed: 79, nodes: ['sole_resist'] },
    { mode: 'furious', seed: 7, nodes: ['fury_wing'] },
    { mode: 'furious-rest', seed: 7, nodes: ['fury_wing'] },
    { mode: 'down', seed: 7, nodes: ['raid'] },
    { mode: 'down-plain', seed: 7, nodes: ['raid', 'gather'] },
    { mode: 'wild', seed: 11, nodes: ['wild'] },
    { mode: 'elephant', seed: 41, nodes: [] },
    { mode: 'elephant-blocked', seed: 41, nodes: [] },
    { mode: 'chain', seed: 34, nodes: ['chain_heal', 'preserve', 'gather'] },
    { mode: 'chain-plain', seed: 34, nodes: ['chain_heal', 'gather'] },
    { mode: 'hunt', seed: 23, nodes: ['hunt', 'raid', 'pet_drain', 'lion_kill', 'gather'] },
    { mode: 'follow', seed: 41, nodes: ['drain', 'lion_follow', 'lion_power'] },
    { mode: 'follow-lifesteal', seed: 7, nodes: ['drain', 'lion_follow'] },
    { mode: 'sky', seed: 15, nodes: ['long_sky', 'soul'] },
    { mode: 'greed', seed: 34, nodes: ['greed', 'rage_return', 'hunt', 'raid', 'pet_drain'] },
  ];
  const passives = definition.paths.flatMap(path => path.nodes.flatMap(node => node.passives ?? [])).map(entry => entry.definition);
  const actual = scenarios.map(({ mode, seed, nodes }) => {
    const { input } = xiaoyueBattle({ seed, level: 60, enemyCount: 5, extraUnits: [
      { id: 'ally', name: '队友', side: 0, kind: 'player', attrs: { hp: 5000, maxHp: 5000 },
        tags: mode === 'sole-team' ? ['sect.xiaoyue'] : [],
      },
      { id: 'hunter', name: '对手', side: 1, kind: 'player', skills: ['test.finisher'],
        attrs: { hp: 120000, maxHp: 120000, speed: 900, physicalAtk: 400 } },
      { id: 'foe-pet', name: '对手灵兽', side: 1, kind: 'pet', ownerId: 'hunter', passives: ['beast.lifesteal'],
        attrs: { hp: 10000, maxHp: 10000, speed: 20 } },
    ] });
    input.skills.push({ id: 'test.control-immunity', name: '免控',
      tags: ['passive'], targeting: { side: 'self' }, effects: [], innate: { immuneStatusCategories: ['control'] } });
    const selected = nodes.map(node => passives.find(passive => passive.id === 'xiaoyue.passive.mobile.' + node)!);
    input.units[0].passives = [...input.units[0].passives ?? [], ...selected.map(passive => passive.id)];
    input.units[0].attrs.critRate = 1;
    input.skills.push(...selected, { id: 'test.finisher', name: '收尾', tags: ['support'], targeting: { side: 'enemy', mode: 'all' },
      effects: [{ type: 'strike', kind: 'fixed', targetHpFraction: { basis: 'current', ratio: 1 } }] });
    let battle = createBattle(input);
    const owner = battle.unit('s');
    const transform = statusesOf(owner).find(status => status.id === STATUS.Transform)!;
    if (mode.startsWith('furious')) {
      transform.remainingRounds = 2;
      owner.flags.skipNextAction = mode === 'furious-rest';
    }
    if (mode.startsWith('down') || mode === 'follow-lifesteal') {
      const pool = input.skills.find(skill => skill.id === SKILL.Transform)!.passiveBorrowing!;
      owner.passiveGrants = [{ poolKey: pool.factKey, skillId: 'beast.lifesteal' }];
    }
    if (mode.startsWith('down')) {
      owner.attrs.hp = 30;
      for (let index = 0; index < (mode === 'down' ? 3 : 1); index++) battle.applyStatus('s', STATUS.Raid, 1);
      if (mode === 'down-plain') removeStatusInstances(owner, statusesOf(owner).filter(status => status.id === STATUS.Transform));
    }
    if (mode.startsWith('chain') || mode.startsWith('follow') || mode === 'hunt' || mode === 'greed') owner.attrs.hp = 4000;
    if (mode === 'elephant-blocked') battle.unit('t0').passives.push('test.control-immunity');
    if (mode === 'hunt' || mode === 'greed' || mode === 'wild') battle.unit('foe-pet').attrs.hp = 1;
    if (mode === 'wild') battle.unit('pet').attrs.hp = 1;
    if (mode === 'greed') {
      battle.applyStatus('s', STATUS.Breath, 4);
      battle.unit('t0').attrs.hp = 1;
    }
    if (mode === 'sky') {
      battle.applyStatus('s', STATUS.Gather, 5);
      battle.applyStatus('s', STATUS.FuryWing, 1);
    }
    const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
    const play = (commands: Record<string, Command> = {}) => {
      for (const unit of battle.state.units) if (isStanding(unit))
        battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      battle = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
    };
    if (mode.startsWith('furious')) {
      play();
      play({ s: cast(SKILL.EagleStrike) });
    } else if (mode.startsWith('down')) play({ hunter: { type: 'attack', target: 's' } });
    else if (mode === 'wild') play({ s: cast(SKILL.LionStrike, 'foe-pet'), hunter: { type: 'attack', target: 'pet' } });
    else if (mode.startsWith('elephant')) play({ s: cast(SKILL.ElephantSeal) });
    else if (mode.startsWith('chain')) play({ s: cast(SKILL.ChainStrike) });
    else if (mode === 'hunt') play({ s: cast(SKILL.LionStrike, 'foe-pet') });
    else if (mode.startsWith('follow')) play({ s: cast(SKILL.LionStrike) });
    else if (mode === 'sky') play({ s: cast(SKILL.EagleStrike) });
    else if (mode === 'greed') play({ s: cast(SKILL.RageEagle) });
    else play();
    const snapshot = battle.snapshot();
    return {
      mode,
      state: hash({ ...snapshot, units: snapshot.units.map(unit => ({ ...unit, skillOverrides: {} })) }),
      events: hash(battle.log()),
      replay: hash({ frames: timeline.frames, final: replaySeeker(timeline)(timeline.frames.length) }),
    };
  });
  expect(actual).toMatchInlineSnapshot(`
    [
      {
        "events": "9d4b94ccf5f51554231efc0d4c4357582c74f70c5a1988ed453d0a50722d4ea8",
        "mode": "sole",
        "replay": "d023377816549c7263ac06d80c3a4545a0a496d5baf03f9b7ba13353b9dc035b",
        "state": "3ac4933a66be1a8854db2090526ac2b96cd7909a5f4cf3f499e0800118d8af13",
      },
      {
        "events": "c0f8876f37720ab8996194e528589f76205baf1c6b5ea43dfb6ccfe1dc019bc5",
        "mode": "sole-team",
        "replay": "d023377816549c7263ac06d80c3a4545a0a496d5baf03f9b7ba13353b9dc035b",
        "state": "7e84a8289c67ae7f3244e654a892f6f0221590cee877eb3032efd595db9415f0",
      },
      {
        "events": "4bd79deea9a3912bb7bb7073d230139dbf70f8918fa91c6c0106af39250cfbc4",
        "mode": "furious",
        "replay": "86d6823dec89c4ea54a86c6741fc25984cabc11f3558d42119749d3eff16b93f",
        "state": "16fe840f83c6fc5209c10d4a6ec285424b3c0c3201d73d332c086b0fa66c7aa9",
      },
      {
        "events": "60ab01e539c3b72e8397079a845f26a2849e9e71fac2de9ac1fd0635de659a84",
        "mode": "furious-rest",
        "replay": "86d6823dec89c4ea54a86c6741fc25984cabc11f3558d42119749d3eff16b93f",
        "state": "d6f10683d4ec2e04d3770542a892760d6bc41c1678ddb1414c3b78cd611d0100",
      },
      {
        "events": "b71abfd353e82b1e734b6bfbc60de028c7dc963b1e3f766d492864d4ed06854c",
        "mode": "down",
        "replay": "47de881d638f7e769a13480c0191d8ae502572fb3fdff479bf445153b38f532a",
        "state": "06374dc77ef353a3587e50e6cd6fd08f0bc1ff5dad6139a040e888e33c99aaec",
      },
      {
        "events": "798d52e06965b69d674b038569380c36b61e8d8bb1648e7ff06b41bfdec130a3",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "f4c8bf6427b885b511a5e539776bd421f7dff8559da6bb64166594c7432f617b",
      },
      {
        "events": "6be253dfd781403779c6a9ddd4da25741458d2de3af4c0a199cb00208faa655c",
        "mode": "wild",
        "replay": "2142390d4d846093ea11d1c94d96b69ee21caf5221157363248a919b472bdc06",
        "state": "dcba54ca20736b4a67bbc08a37df70d832885b38a171712437ee4bb20cec7717",
      },
      {
        "events": "18321027e965dc717ced6685360112c5a365611fccffce4bf33a4d96f34e9d56",
        "mode": "elephant",
        "replay": "db85e142f974a5b408ad506725620671199f34be3da77a2666e859f3f2f51048",
        "state": "b2b646d9afdce495a86faeff093d360ad61f1c86b6cfd7ae611afc77458b3fe8",
      },
      {
        "events": "18321027e965dc717ced6685360112c5a365611fccffce4bf33a4d96f34e9d56",
        "mode": "elephant-blocked",
        "replay": "db85e142f974a5b408ad506725620671199f34be3da77a2666e859f3f2f51048",
        "state": "bb5d01e9eac77ea48b39646220668958e3b5d3fc2b72ea6a3e6f509e44541764",
      },
      {
        "events": "094d47fa034b3c21063265ee541671ceeab1de33c7b0c32684be7db8b9b3ed6a",
        "mode": "chain",
        "replay": "8dfda810ca31517f6bceb6e00bdcc0780a9f7be757ea1ff2fc97fd799257a489",
        "state": "592a4958c049f72c5315978073e0cfd760163b4f52a65433b8603cc36a142db7",
      },
      {
        "events": "7ae573faeb11c3cc86cbdeb85352f8b1856fe23f6c5763e4afced485a6bf51a2",
        "mode": "chain-plain",
        "replay": "38547b12e4490d5abca0871208fef2652d45195522fd0e6195ddcf27efb8c7a8",
        "state": "54bf27c690ac437fab6ab40e9a0439503623fd883144641dc59c9684a6247fa3",
      },
      {
        "events": "f5b67c60cca5b583c90bda3e60faff85948bc00a2927e3290e9f728fa206f211",
        "mode": "hunt",
        "replay": "590314d47badeb7a2af0a224a16b283ed2e870453404261f67ab14fad12dec11",
        "state": "7b74444da0e112d51659135dee90066bfcfbe0efb042bd056598923aa2c7ae6d",
      },
      {
        "events": "1a12fe31005b30f38114b035e6fc01b965690b03128dcad3c454ffe741f74fa6",
        "mode": "follow",
        "replay": "55a88bf854e80fb8dbecb641547346ae592c40d980e7b346fce6f0c5abdccd51",
        "state": "351ee3f59dac6864b363d0cfb3e0cf4262c8668c7b7ce7fd94e809d111e2de17",
      },
      {
        "events": "573b7234211fda836a27b30bd860d7e4620ddf29f5ff83490c5d10b52a2f45fd",
        "mode": "follow-lifesteal",
        "replay": "0d7e68ef1b89baaa5428e1e3d88e6c35f88f2dfe9444d992d2cf95e1709fc070",
        "state": "67eebbeb8778faea865b6086314261b282257860bc50b7e115c8f1ce07461446",
      },
      {
        "events": "2f7131374c9936df40120120b4e9c76db0508a384b14da00fc1cf879a4b29ec2",
        "mode": "sky",
        "replay": "d2124cd3f0d00a5109e8dee1dd04c7f608092fd08e39f8580559ebe4c414b525",
        "state": "d8c35d8609caaf80306be471299147de3a80f27b84978cd58f444c29ef9c09e9",
      },
      {
        "events": "53787889aa62ae392aed3e19e02165ec154f90bdf2c7eb182ed44558ed7c1a3b",
        "mode": "greed",
        "replay": "7616e354d1819b3c8986cc5ff85e1c581065d197d9f9e167abb6ba4ea4f27409",
        "state": "1bc22414be77612b85af202e98cfb22945cd7139487a7ad6af1c1115492e74f0",
      },
    ]
  `);
});

it('固定种子保留护主先于命中判定、并击整招、入伤倍率与同愈的战报', () => {
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const modes = [
    ['protect', 'protect', 7], ['miss', 'protect_bond', 23], ['petStrike', 'pet_strike', 7],
    ['spell', 'cloudguard', 195], ['physical', 'reject', 196], ['heal', 'pet_heal', 7], ['eagle', 'soul', 197],
  ] as const;
  const actual = modes.map(([mode, node, seed]) => {
    const { input } = xiaoyueBattle({ seed, enemyCount: 4, extraUnits: [
      { id: 'ally', kind: 'player', side: 0, name: '队友', attrs: { hp: 5000, maxHp: 5000, speed: 1100 } },
      { id: 'attacker', kind: 'player', side: 1, name: '对手', attrs: { hp: 8000, maxHp: 8000, speed: 100, physicalAtk: 600 } },
      { id: 'foe-pet', kind: 'pet', side: 1, ownerId: 'attacker', name: '对手灵兽', attrs: { hp: 5000, maxHp: 5000, speed: 80, magicAtk: 500 } },
    ] });
    const owner = input.units[0];
    const passive = definition.paths.flatMap(path => path.nodes.flatMap(entry => entry.passives ?? []))
      .find(entry => entry.definition.id === 'xiaoyue.passive.mobile.' + node)!.definition;
    owner.passives = [...owner.passives ?? [], passive.id];
    input.skills.push(passive,
      { id: 'test.multihit', name: '两段物理', tags: ['physical'], targeting: { side: 'enemy' },
        effects: [{ type: 'strike', kind: 'physical', hits: 2, power: 200 }] },
      { id: 'test.magic', name: '法术', tags: ['spell'], targeting: { side: 'enemy' },
        effects: [{ type: 'strike', kind: 'spell', power: 500 }] },
      { id: 'test.heal', name: '治疗', tags: ['support'], targeting: { side: 'ally' },
        effects: [{ type: 'heal', power: 700 }] });
    input.units.find(unit => unit.id === 'attacker')!.skills = ['test.multihit'];
    input.units.find(unit => unit.id === 'pet')!.skills = ['test.multihit'];
    input.units.find(unit => unit.id === 'foe-pet')!.skills = ['test.magic'];
    input.units.find(unit => unit.id === 'ally')!.skills = ['test.heal'];
    if (mode === 'miss') input.ruleset.formulas = { ...input.ruleset.formulas, normalAttackHitChance: () => 0 };
    let battle = createBattle(input);
    if (mode === 'heal') {
      battle.unit('s').attrs.hp = 3000;
      battle.unit('pet').attrs.hp = 1000;
    }
    if (mode === 'eagle') {
      battle.applyStatus('s', STATUS.Gather, 5);
      battle.applyStatus('s', STATUS.Gather, 5);
    }
    const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
    const play = (commands: Record<string, Command>) => {
      for (const unit of battle.state.units) if (isStanding(unit))
        battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      battle = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
    };
    if (mode === 'protect' || mode === 'miss') {
      if (mode === 'protect') play({ ally: { type: 'protect', target: 's' }, attacker: cast('test.multihit', 's') });
      play({ attacker: mode === 'miss' ? { type: 'attack', target: 's' } : cast('test.multihit', 's') });
      if (mode === 'miss') expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'miss', sourceId: 'attacker' }));
      expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId === 'xiaoyue.protect')).toHaveLength(1);
    } else if (mode === 'petStrike') {
      play({ pet: cast('test.multihit') });
      expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId === 'xiaoyue.pet_strike')).toHaveLength(1);
    } else if (mode === 'heal') {
      play({ ally: cast('test.heal', 's') });
      expect(battle.unit('pet').attrs.hp).toBe(1700);
    } else if (mode === 'spell') play({ 'foe-pet': cast('test.magic', 's') });
    else if (mode === 'physical') play({ attacker: cast('test.multihit', 's') });
    else play({ s: cast(SKILL.EagleStrike) });
    const snapshot = battle.snapshot();
    return {
      mode, state: hash({ ...snapshot, units: snapshot.units.map(unit => ({ ...unit, skillOverrides: {} })) }),
      events: hash(battle.log()),
      replay: hash({ frames: timeline.frames, final: replaySeeker(timeline)(timeline.frames.length) }),
    };
  });
  expect(actual).toMatchInlineSnapshot(`
    [
      {
        "events": "22534118e2355a46db839e92369386eb5ffa3d17736d5de9f5d3b66fb9b0d680",
        "mode": "protect",
        "replay": "d939077d945a22927b7a8517f42095f2ab1c698ab326968cf64f5c16180daa16",
        "state": "1d75ad9391525a913bf7712e242f3357ff5b52d34da704d2c3cc8b93dce8a0c3",
      },
      {
        "events": "2c092534d3b7bef4e0e085c065b804a90782e0736a1366911ffc02d790a4c760",
        "mode": "miss",
        "replay": "57d98f68b1ef795e8c8a61b14f1fe07bd0c0393c69b013209dab81ec438b9ce1",
        "state": "f0615a4dffff134220296906dfaa2fb110e55d6032edd66f1d2020e2d5d933ad",
      },
      {
        "events": "f0603e94020c271193c5d6e8c767f3e1bffe440435ed52d5f3f854352434a6a6",
        "mode": "petStrike",
        "replay": "b9f59a7d2136ac3ecfc6a1d92107d35dee010155f96acb7416a3be3d7e599006",
        "state": "9545e5bc1770d5b5819d8b5527367982df3d921ecc9b63a19b83ba9588023e94",
      },
      {
        "events": "9d61714227b74dd2580846815be5ecff880f4c8ad62b4dc00124859c71e9cfd6",
        "mode": "spell",
        "replay": "480d9c19e86314188446a86317819bcc91ba3b3d2c53329142a3d5ff01a14241",
        "state": "bf534a44990bb269535fbc1409b653a919320ee015098cf905f840250988bb15",
      },
      {
        "events": "e946a8f5dddcd6215f26063d8953c364c402fc6d9f97585a281164fe346fe5b2",
        "mode": "physical",
        "replay": "d9cf99b320f60f42f557a0faaa3b192fc169fccf71ebb31dc147926cf448d9e1",
        "state": "4ed433bc2d75227d464d063aef9df0c11679a4123466611833dd7df2179387a4",
      },
      {
        "events": "e95138d668dbd32f4a9c4196d0314120ea67f772cd14c6f7ef6f7e80d4ca6524",
        "mode": "heal",
        "replay": "d34cb4ff10abfc80349d75ed21ea0575d197be282d51d5fa54805602147030cb",
        "state": "877510dd3c422d3f3c7d5e71472e464852ee6f00c5e21b53662df514e54a4f74",
      },
      {
        "events": "9aa3113a8d137fde92eb4d87e920bcdfa29a2defa1a838767b6f867ffaf30e9f",
        "mode": "eagle",
        "replay": "a2ca89959182b1da984f5b3f9ba2e4fc7839a5fd37ac1524950cc0557d0ecaca",
        "state": "2eccf6467b990ae40a9c7d0ce7d88273d1650299be0c762f0e5b315da04014d4",
      },
    ]
  `);
});

it('固定种子保留兽形扣时、裂甲快照、养息易主和每跳回放', () => {
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const scenarios = [
    { name: '开场及五次主动续形', seed: 875, slots: [1, 1], kind: 'transform' },
    { name: '额外续形与同源刷新', seed: 41, slots: [1, 1, 1], kind: 'unbound' },
    { name: '兽形自然解除时同步卸甲', seed: 886, slots: [1, 1, 1], kind: 'expire' },
    { name: '异源低量刷新及人物战意', seed: 900, slots: [1, 2, 3, 3, 3, 3], kind: 'breath' },
    { name: '灵兽养息末跳无战意', seed: 905, slots: [], kind: 'pet' },
  ];
  const actual = scenarios.map(({ name, seed, slots, kind }) => {
    const breath = SKILL.ManaBreath;
    const { input, battle: initial } = xiaoyueBattle({ seed, slots, level: 120,
      extraUnits: kind === 'breath' ? [
        { id: 'a', name: '受术者', kind: 'player', side: 0, attrs: { mp: 0, maxMp: 600 },
          resources: [{ id: 'combat.resource.rage', name: '战意', current: 10, max: 150 }] },
        { id: 'w', name: '接手续力', kind: 'player', side: 0, attrs: { hp: 1000, maxHp: 1000, speed: 100 },
          skills: [breath], skillLevels: { [breath]: 40 } },
      ] : [],
    });
    let battle = initial;
    if (kind === 'pet') Object.assign(battle.unit('pet').attrs, { mp: 0, maxMp: 1000 });
    if (kind === 'unbound') battle.unit('s').attrs.critRate = 1;
    const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
    const play = (commands: Record<string, Command> = {}) => {
      for (const unit of battle.state.units) if (isStanding(unit))
        battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      battle = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
    };
    if (kind === 'transform') {
      for (let index = 0; index < 5; index++) play({ s: cast(SKILL.Transform, 's') });
      expect(statusesOf(battle.unit('s')).find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(9);
    } else if (kind === 'unbound' || kind === 'expire') {
      for (let index = 0; index < 5; index++) play();
      play({ s: cast(SKILL.DemonUnbound, 's') });
      if (kind === 'unbound') {
        play({ s: cast(SKILL.DemonUnbound, 's') });
        expect(effectiveAttrs(battle.unit('s')).physicalDef).toBe(90);
        play({ s: cast(SKILL.LionStrike) });
      } else for (let index = 0; index < 6; index++) play();
      expect(statusesOf(battle.unit('s')).some(status => status.id === STATUS.Unbound)).toBe(false);
    } else {
      const recipient = kind === 'breath' ? 'a' : 'pet';
      play({ s: cast(breath, recipient) });
      if (kind === 'breath') play({ w: cast(breath, recipient) });
      for (let index = 0; index < 3; index++) play();
      expect(battle.unit(recipient).attrs.mp).toBe(kind === 'breath' ? 550 : 320);
    }
    const normalize = ({ skillOverrides: _overrides, combatFacts, ...unit }: Unit) => {
      const facts = Object.fromEntries(Object.entries(combatFacts ?? {}).filter(([key]) => key !== 'xiaoyue_unbound_def'));
      return { ...unit, combatFacts: Object.keys(facts).length ? facts : undefined };
    };
    const snapshot = battle.snapshot();
    return {
      name,
      state: hash({ ...snapshot, units: snapshot.units.map(normalize) }),
      events: hash(battle.log()),
      replay: hash({ frames: timeline.frames, final: replaySeeker(timeline)(timeline.frames.length) }),
    };
  });
  expect(actual).toMatchInlineSnapshot(`
    [
      {
        "events": "0bf23f8cd26a713f497938149e77cfde736b57bf3049f4f1db24d022d7f3ae34",
        "name": "开场及五次主动续形",
        "replay": "4278984aed93d5da78fe9162e0265f921f0373575d82966ab0e81ce079aee98e",
        "state": "7c680277742f90f8caff59137bd7f6af5792cf9dfcc2ad2bdf1fd62078930756",
      },
      {
        "events": "d4212c764ab834f53ee8acfdd284319a681ce9ee265bddb815e10302dff9a0d9",
        "name": "额外续形与同源刷新",
        "replay": "53ee5cce0a188a8cb478fc404d4221f92274563f10f60a1a6563c0e7e115529c",
        "state": "e6bc867a9e7720f11832b65c3d9def414f384d6b72cb481640d41c56d2b4d722",
      },
      {
        "events": "4ae0eb2126a4a2ad0444f0da87df2b1ac5ba7158dbe318f6f5764dd93d6ef5f2",
        "name": "兽形自然解除时同步卸甲",
        "replay": "f647b878c2f8dbe7bdfe320091753e315f6fd5460b12b998cb211f3542c6aeda",
        "state": "89766417dcaf75789f150571ca33c95a03b4c0727e509b0fab69a8449bc10a55",
      },
      {
        "events": "65b0f47f955569ae34fc6382f66b7335fa80fbad585fe3ea1e4e18d5d1ce9adc",
        "name": "异源低量刷新及人物战意",
        "replay": "999c689f18b592d27741636dd13f9d67c1183af6497f369d24ce014d219d52b8",
        "state": "087dd6942d91dd5fd2ae26dafba3c34e0868f5ce0a9422535712f5f2206b2a85",
      },
      {
        "events": "8038664d04d6bea83783b9daab7fbf44991b9e566dc58b71dd044d3726aaf427",
        "name": "灵兽养息末跳无战意",
        "replay": "b9d6426ccdfa81a84094eb4dd93211623531a058da5d144a9d7bf2986683b5e9",
        "state": "82d27749e022d19a3efedc0e2156f53394b30b88ac14033f04901e1abb45a454",
      },
    ]
  `);
});

it('一级免费进兽形，耗尽后同一神通报价和实际动作都改为60法力兽形', () => {
  const { battle } = xiaoyueBattle({ level: 1 });
  const query = () => battle.queryCommands('s').skills.find(skill => skill.skillId === SKILL.LionStrike);
  expect(query()?.costs.mp).toBe(80);
  expect(statusesOf(battle.unit('s')).find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(6);
  playRound(battle, cast(SKILL.LionStrike));
  expect(battle.log().some(event => event.type === 'damage' && event.sourceId === 's')).toBe(true);
  for (let i = 0; i < 5; i++) playRound(battle);
  const player = battle.unit('s');
  player.attrs.mp = 59;
  expect(query()).toMatchObject({ resolvedSkillId: SKILL.Transform, selectableTargetIds: ['s'], costs: { mp: 60 }, canExecuteNow: false });
  playRound(battle, cast(SKILL.LionStrike));
  expect(player.attrs.mp).toBe(59);
  player.attrs.mp = 60;
  playRound(battle, cast(SKILL.LionStrike));
  expect(player.attrs.mp).toBe(0);
  expect(player.flags.skipNextAction).toBeFalsy();
  expect(statusesOf(player).find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(5);
  expect(battle.log().filter(event => event.type === 'actionStart' && event.unitId === 's').at(-1)).toMatchObject({
    command: { skillId: SKILL.Transform, targets: ['s'] },
  });
});

it('人物、灵兽和敌人仅在普攻时判定闪避，鹏击、连环击和灵兽技能不消耗命中判定', () => {
  const { input } = xiaoyueBattle({ enemyCount: 6 });
  const roll = vi.fn(() => 0);
  input.ruleset.formulas = { ...input.ruleset.formulas, normalAttackHitChance: roll };
  const pet = input.units.find(unit => unit.id === 'pet')!;
  pet.skills = ['beast.barrier-breaker', 'beast.wind-strike'];
  Object.assign(pet.attrs!, { mp: 1000, maxMp: 1000 });
  const battle = createBattle(input);
  const attack = { type: 'attack', target: 't0' } as const;
  playRound(battle, attack, { pet: attack, t0: { type: 'attack', target: 's' } });
  expect(roll).toHaveBeenCalledTimes(3);
  expect(battle.log().flatMap(e => e.type === 'miss' ? [e.sourceId] : []).sort()).toEqual(['pet', 's', 't0']);
  roll.mockClear();
  playRound(battle, cast(SKILL.EagleStrike), { pet: cast('beast.barrier-breaker') });
  playRound(battle, { type: 'defend' }, { pet: cast('beast.wind-strike') });
  playRound(battle, cast(SKILL.ChainStrike));
  expect(roll).not.toHaveBeenCalled();
  expect(battle.log().filter(e => e.type === 'damage' && e.sourceId === 's')).toHaveLength(12);
  expect(battle.log().flatMap(e => e.type === 'damage' && e.sourceId === 'pet' ? [e.kind] : [])).toEqual(['physical', 'fixed']);
});

it.each([
  [SKILL.EagleStrike, 89, 6, 95],
  [SKILL.EagleStrike, 90, 6, 85],
  [SKILL.RageEagle, 120, 8, 90],
] as const)('%s 在心法 %i 级时各目标等倍率，只有首目标额外穿透', (skill, level, count, firstDef) => {
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate >= 1);
  const { battle } = xiaoyueBattle({ level, enemyCount: 8 });
  if (skill === SKILL.RageEagle) removeStatusInstances(battle.unit('s'), statusesOf(battle.unit('s')));
  const commands = Object.fromEntries(Array.from({ length: 8 }, (_, i) =>
    ['t' + i, { type: 'attack', target: 's' } as const]));
  playRound(battle, cast(skill, 't7'), commands);
  const hits = battle.log().flatMap(e => e.type === 'damage' && e.sourceId === 's' ? [e.amount] : []);
  const damage = (def: number) => Math.floor(1000 * 1.08 - def + level + 20);
  expect(hits).toEqual([damage(firstDef), ...Array(count - 1).fill(damage(skill === SKILL.RageEagle ? 100 : 95))]);
});

it.each([59, 60])('心法 %i 级的连环击逐段衰减，附伤只取心法等级', level => {
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate >= 1);
  const { battle } = xiaoyueBattle({ level });
  playRound(battle, cast(SKILL.ChainStrike), { t0: { type: 'attack', target: 's' } });
  const hits = battle.log().flatMap(e => e.type === 'damage' && e.sourceId === 's' ? [e.amount] : []);
  const factors = [1, 0.82, 0.67, 0.55, 0.45, 0.37].slice(0, level < 60 ? 5 : 6);
  expect(hits).toEqual(factors.map(k => Math.floor((1000 * 1.08 - 95 + level) * k)));
});

it('鹏击按合法目标收费，连环击分档，休息只限制人物并且连环击耗尽兽形', () => {
  for (const [level, count, hits] of [[59, 4, 5], [60, 5, 6], [69, 5, 6], [70, 6, 6], [90, 6, 6]]) {
    const { battle } = xiaoyueBattle({ level, enemyCount: 7 });
    expect(battle.queryCommands('s').skills.find(skill => skill.skillId === SKILL.EagleStrike)).toMatchObject({
      targetCount: count, costs: { mp: 40 * count },
    });
    playRound(battle, cast(SKILL.EagleStrike, 't6'));
    const player = battle.unit('s');
    expect(player.attrs.mp).toBe(1000 - count * 40);
    expect(battle.log().filter(event => event.type === 'damage' && event.sourceId === 's')).toHaveLength(count);
    playRound(battle, cast(SKILL.ChainStrike), { pet: { type: 'attack', target: 't0' } });
    expect(battle.log().some(event => event.type === 'damage' && event.sourceId === 'pet')).toBe(true);
    expect(player.attrs.mp).toBe(1000 - count * 40);
    playRound(battle, cast(SKILL.ChainStrike));
    expect(battle.log().filter(event => event.type === 'damage' && event.sourceId === 's')).toHaveLength(count + hits);
    expect(statusesOf(player).some(status => status.id === STATUS.Transform)).toBe(false);
  }
});

it('镇形保持兽形且硬控跨当轮和下一轮，养息可指向队友并暂停一次兽形扣时', () => {
  const { battle } = xiaoyueBattle({ level: 60 });
  const player = battle.unit('s');
  playRound(battle, cast(SKILL.ElephantSeal));
  expect(statusesOf(player).find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(5);
  expect(effectiveAttrs(player).speed).toBe(500);
  expect(statusesOf(battle.unit('t0')).find(status => status.id === STATUS.Seal)?.remainingRounds).toBe(1);
  playRound(battle);
  expect(statusesOf(battle.unit('t0')).some(status => status.id === STATUS.Seal)).toBe(false);
  battle.unit('pet').attrs.mp = 0;
  battle.unit('pet').attrs.maxMp = 1000;
  playRound(battle, cast(SKILL.ManaBreath, 'pet'));
  expect(player.attrs.hp).toBe(9500);
  expect(statusesOf(player).find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(4);
  for (let i = 0; i < 3; i++) playRound(battle);
  expect(battle.unit('pet').attrs.mp).toBe(200);
  expect(statusesOf(battle.unit('pet')).some(status => status.id === STATUS.Breath)).toBe(false);
});

it('绝技无需兽形，按实际绝技档加目标，实扣共享战意并进入休息', () => {
  const { battle } = xiaoyueBattle({ level: 120, enemyCount: 8 });
  removeStatusInstances(battle.unit('s'), statusesOf(battle.unit('s')));
  const quote = battle.queryCommands('s').skills.find(skill => skill.skillId === SKILL.RageEagle);
  expect(quote).toMatchObject({ targetCount: 8, canExecuteNow: true, costs: { mp: 0, resources: [{ amount: 130 }] } });
  playRound(battle, cast(SKILL.RageEagle));
  expect(battle.log().filter(event => event.type === 'damage' && event.sourceId === 's')).toHaveLength(8);
  expect(battle.unit('s').resources[0].current).toBe(0);
  expect(battle.unit('s').flags.skipNextAction).toBe(true);
  expect(statusesOf(battle.unit('s'))).toHaveLength(0);
});

it('狮魄为狮搏与回狮追击各附加一次人物等级，心法等级独立计算', () => {
  const { battle, input } = xiaoyueBattle({ branch: 1, slots: [2, 2, 2, 1], level: 180 });
  battle.unit('s').skillLevels[SKILL.LionStrike] = 100;
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate === 0.4 || rate >= 1);
  const seen: number[] = [];
  const formulas = input.ruleset.formulas;
  const baseDamage = formulas.baseDamage;
  formulas.baseDamage = detail => {
    if (detail.source.id === 's') seen.push(detail.power);
    return baseDamage(detail);
  };
  playRound(battle, cast(SKILL.LionStrike));
  expect(seen).toEqual([280, 280]);
});

it('狮搏和镇形在扣防后按段倍率放大或衰减心法附伤', () => {
  const { battle, input } = xiaoyueBattle({ level: 60 });
  const seen: number[][] = [];
  const formulas = input.ruleset.formulas;
  const baseDamage = formulas.baseDamage;
  formulas.baseDamage = detail => {
    if (detail.source.id === 's') seen.push([detail.source.attrs.physicalAtk, detail.target.attrs.physicalDef, detail.power, detail.coeff]);
    return baseDamage(detail);
  };
  playRound(battle, cast(SKILL.LionStrike));
  playRound(battle, cast(SKILL.ElephantSeal));
  expect(seen).toEqual([[1000, 95, 60, 1.15], [1000, 95, 60, 0.9]]);
});

afterEach(() => vi.restoreAllMocks());

function defaultCommand({ battle, input }: ReturnType<typeof xiaoyueBattle>, pathId: string = PATH.Blood) {
  return automaticCommands(battle.snapshot(), 's', input.skills, id => battle.queryCommands(id), {
    statusDefs: input.statusDefs, strategies: { s: defaultAutoStrategy(pathId) },
  }).find(entry => entry.unitId === 's')!.command;
}

it('两派默认战术按当前可攻击人数计数，隐身对手被看破后才计入', () => {
  for (const pathId of [PATH.Blood, PATH.Bond]) {
    const setup = xiaoyueBattle({ enemyCount: 1, extraUnits: [
      { id: 'stealth1', side: 1, name: '隐身灵兽', kind: 'pet', attrs: { hp: 10000 }, passives: ['beast.stealth'] },
      { id: 'stealth2', side: 1, name: '隐身灵兽', kind: 'pet', attrs: { hp: 10000 }, passives: ['beast.stealth'] },
    ] });
    expect(defaultCommand(setup, pathId)).toMatchObject({ skillId: SKILL.LionStrike });
    setup.battle.unit('s').passives.push('beast.perception');
    const expected = pathId === PATH.Blood ? SKILL.RageEagle : SKILL.EagleStrike;
    expect(defaultCommand(setup, pathId)).toMatchObject({ skillId: expected });
  }
});

it('百相默认托管出手前复判人数，队友先击倒敌人时保留战意，续载结果一致', () => {
  const setup = xiaoyueBattle({ enemyCount: 3, extraUnits: [
    { id: 'fast', side: 0, name: '快手队友', kind: 'player', attrs: { speed: 9999, physicalAtk: 100000 } },
  ] });
  const { battle, input } = setup;
  battle.unit('t0').attrs.hp = 1;
  const planned = defaultCommand(setup);
  expect(planned).toMatchObject({ skillId: SKILL.RageEagle });
  for (const unit of battle.state.units) {
    battle.submit(unit.id, unit.id === 's' ? planned : unit.id === 'fast'
      ? { type: 'attack', target: 't0' } : { type: 'defend' });
  }
  const restored = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
  battle.lockAndResolve();
  restored.lockAndResolve();
  expect(restored.snapshot()).toEqual(battle.snapshot());
  expect(restored.log()).toEqual(battle.log());
  expect(battle.unit('t0').flags.dead).toBe(true);
  expect(battle.unit('s').resources[0].current).toBe(130);
  expect(battle.log().find(event => event.type === 'actionStart' && event.unitId === 's')).toMatchObject({
    command: { skillId: SKILL.LionStrike },
  });

  const manual = xiaoyueBattle({ enemyCount: 3, extraUnits: input.units.filter(unit => unit.id === 'fast') }).battle;
  manual.unit('t0').attrs.hp = 1;
  playRound(manual, cast(SKILL.RageEagle), { fast: { type: 'attack', target: 't0' } });
  expect(manual.unit('s').resources[0].current).toBe(0);
});

it('百相默认托管按出手时的血线改用连环击', () => {
  const { input } = xiaoyueBattle({ extraUnits: [
    { id: 'fast', side: 0, name: '快手队友', kind: 'player', attrs: { speed: 9999 }, skills: ['chip'] },
  ] });
  input.units.find(unit => unit.id === 't0')!.attrs.hp = 40000;
  input.skills.push({ id: 'chip', name: '快攻', tags: ['support'], targeting: { side: 'enemy' },
    effects: [{ type: 'strike', kind: 'fixed', power: 20000 }] });
  const battle = createBattle(input);
  const planned = defaultCommand({ battle, input });
  expect(planned).toMatchObject({ skillId: SKILL.LionStrike });
  playRound(battle, planned, { fast: cast('chip') });
  expect(battle.log().find(event => event.type === 'actionStart' && event.unitId === 's')).toMatchObject({
    command: { skillId: SKILL.ChainStrike },
  });
});

it('鹏击嗜血附伤与同一击一起享受防御减伤', () => {
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate >= 1);
  function damage(hasBlood: boolean, defend: boolean) {
    const { battle } = xiaoyueBattle({ slots: hasBlood ? [2, 2, 2, 2] : [2, 2, 2, 1],
      extraUnits: [{ id: 'human', side: 1, name: '人物', kind: 'player', attrs: { hp: 10000, maxHp: 10000 } }] });
    playRound(battle, cast(SKILL.EagleStrike, 'human'), {
      human: defend ? { type: 'defend' } : { type: 'attack', target: 's' },
    });
    return 10000 - battle.unit('human').attrs.hp;
  }
  expect(damage(true, false) - damage(false, false)).toBe(300);
  expect(damage(true, true) - damage(false, true)).toBeLessThan(300);
  expect(damage(true, true) - damage(false, true)).toBeGreaterThan(0);
});
