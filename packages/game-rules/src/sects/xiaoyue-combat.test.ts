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
        "events": "ee7d402fe7f1c3ef97f65ad04dad3e82f8d65eebc05af450386b49f1b817e11a",
        "mode": "furious",
        "replay": "cbb802099d452b2ffd4198865818c40c4c4ce1e953bab60cec2b727fcb4634ad",
        "state": "91d70990465b31806083765ac0bdd1123039106a19607e1c772b262e465877fd",
      },
      {
        "events": "04a9060394934cb9493db7779594b18bf4cf918c0f51faa9158bf19e2a2ab4ed",
        "mode": "furious-rest",
        "replay": "cbb802099d452b2ffd4198865818c40c4c4ce1e953bab60cec2b727fcb4634ad",
        "state": "6fdbfefa332bade577ad9f8ad28bd0312caaf88be5383c6be674bb425ab1fc74",
      },
      {
        "events": "abdb14aae4497542be6db29aad0600461f0a22f6d20063100f6891e02c98386f",
        "mode": "down",
        "replay": "47de881d638f7e769a13480c0191d8ae502572fb3fdff479bf445153b38f532a",
        "state": "06374dc77ef353a3587e50e6cd6fd08f0bc1ff5dad6139a040e888e33c99aaec",
      },
      {
        "events": "445aedf83b69d1cce17308b2dd971e90cafbccd5a7dbbe44faf1e0915d8fa053",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "f4c8bf6427b885b511a5e539776bd421f7dff8559da6bb64166594c7432f617b",
      },
      {
        "events": "f4fc804b52e100732987f9f32fa8bd4971f9eabbf3e6e2e861d7f29cd1207427",
        "mode": "wild",
        "replay": "2142390d4d846093ea11d1c94d96b69ee21caf5221157363248a919b472bdc06",
        "state": "dcba54ca20736b4a67bbc08a37df70d832885b38a171712437ee4bb20cec7717",
      },
      {
        "events": "99108afcd1159b0b0d5e2eeca33a134a550fe99bf66d087fcded8cb9c15cd616",
        "mode": "elephant",
        "replay": "adfce8c4e1dcfdc5367e49b8bcb8acecc08aed1770fc1478611963219a102195",
        "state": "ddae6c052b7b84cc80d170012c8fefee05859b0761706e77fcc62598f1ebd10e",
      },
      {
        "events": "99108afcd1159b0b0d5e2eeca33a134a550fe99bf66d087fcded8cb9c15cd616",
        "mode": "elephant-blocked",
        "replay": "adfce8c4e1dcfdc5367e49b8bcb8acecc08aed1770fc1478611963219a102195",
        "state": "c862c752606b2356aabb01e457a7a000bf5d749c9fca359ee2926c0e069a3f17",
      },
      {
        "events": "a1733aa004a7c6984ddb9c9e0d0a49a1798fcb1f7d40b9978c05cb98653f5b52",
        "mode": "chain",
        "replay": "8588dd3534cf781ddd748d04910f99950f8844709e0aab999fcfc744e186e3b1",
        "state": "aca4cd5bae8cc0da2bcbbfab4a8d37f0b1a21423b7b04d9682c1604b73693eb9",
      },
      {
        "events": "4f7669a8807a95137ec66b4796ca9d9f116b9c80e307257003df79d596f1b948",
        "mode": "chain-plain",
        "replay": "bf39871508cca4ac4c9b39bf0a3d65c6f71a1e1a7445b64b16b8b03125ae1994",
        "state": "e412dbcacfe76d3301f56e4549dbc7cfcdbe12cf396ef53ac63bc51a30a4a71f",
      },
      {
        "events": "f601125d705d6f60be357cf44f4daec394976d7e61ae6cdbda8596e0aadc047b",
        "mode": "hunt",
        "replay": "590314d47badeb7a2af0a224a16b283ed2e870453404261f67ab14fad12dec11",
        "state": "7b74444da0e112d51659135dee90066bfcfbe0efb042bd056598923aa2c7ae6d",
      },
      {
        "events": "91cfe35534720ccec870929dd89405590438f05b3f43c52290a8bc1f0d313872",
        "mode": "follow",
        "replay": "cd570a4166fd0103057c925ab67990160b02e93a433394b9414eb002d4a14931",
        "state": "32078251bef020a28ce48dd331d835e9c2558b0f2ce855a53e94abcc2e9a7708",
      },
      {
        "events": "dde902e1f1a9048c2f68aa46acc2901d929b709d23e975f2c17a25f71add4173",
        "mode": "follow-lifesteal",
        "replay": "5a04e1c876efda340cf27d420d02f405a141a0258525e1bec8c4e4f7c6ee22c6",
        "state": "302468a5814aceb674507dd59a6fb3a812fbb13fd3c1b8c4d2218fe13e75f456",
      },
      {
        "events": "55a462ac842d862b59c3df741d45f0acc85b003c08d2d54f1096abff8352b121",
        "mode": "sky",
        "replay": "4e73899dcc0645e331b71b46195358ddc48cb71a96fe1578de5aa1cb1bd62b54",
        "state": "3cec1b20ff3a0281a23fe82a25843d94bf8125f5fb7139713fd99c8634247a4a",
      },
      {
        "events": "a555e7e2792338325c423d48cd31958dea5ddd15cb8923a81a86ff562e92a588",
        "mode": "greed",
        "replay": "a0ce5d3aa712d483fc14ca44ec4ad174ed974d6b2ab52863fb983ef4a23accdd",
        "state": "15a3820c31d6e0b0838d31e480a63ad4a9cc480c5301f9235bfff21146f28495",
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
        effects: [{ type: 'heal', power: 700, includeHealPower: false }] });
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
        "events": "e88ded444153bca1762170e57bb4bfa910623a2cb101ec9e0a497d9ce31d8a10",
        "mode": "protect",
        "replay": "c9d35cdab20239f24af8d90b150915ac6590a8ebc90edf53f48fc2e407e26e18",
        "state": "a3f97ec7d4e3e2af4a2fcbf3361ae9c94e12727bc9685ae34ce91b21fbe95722",
      },
      {
        "events": "2c092534d3b7bef4e0e085c065b804a90782e0736a1366911ffc02d790a4c760",
        "mode": "miss",
        "replay": "57d98f68b1ef795e8c8a61b14f1fe07bd0c0393c69b013209dab81ec438b9ce1",
        "state": "f0615a4dffff134220296906dfaa2fb110e55d6032edd66f1d2020e2d5d933ad",
      },
      {
        "events": "8465591d99df9573e7387d67ca35e1015f6fd5074faf887970712df77a351f4e",
        "mode": "petStrike",
        "replay": "995817b0c6dfce22f03b0c4b74e74a7123aff2a2733d3e2c27e3e3a8196ec527",
        "state": "ca424197705ecda8a810ed495370308e9e6fffb2ec516426819bc4728016336f",
      },
      {
        "events": "9d61714227b74dd2580846815be5ecff880f4c8ad62b4dc00124859c71e9cfd6",
        "mode": "spell",
        "replay": "480d9c19e86314188446a86317819bcc91ba3b3d2c53329142a3d5ff01a14241",
        "state": "bf534a44990bb269535fbc1409b653a919320ee015098cf905f840250988bb15",
      },
      {
        "events": "591f8d4e52982e99af00cfd9db4e40770cb5f7ab8ce0859668445ea3606bd44e",
        "mode": "physical",
        "replay": "f31b5c5b7153cc74198e7fe5e6c8b85b63e9f37ae082cf0ab95f84c8ba75ce62",
        "state": "d6510ce0fce45c1af4836ef746ae8de809daa3f6797912fd56b4a7c97ca507bc",
      },
      {
        "events": "e95138d668dbd32f4a9c4196d0314120ea67f772cd14c6f7ef6f7e80d4ca6524",
        "mode": "heal",
        "replay": "d34cb4ff10abfc80349d75ed21ea0575d197be282d51d5fa54805602147030cb",
        "state": "877510dd3c422d3f3c7d5e71472e464852ee6f00c5e21b53662df514e54a4f74",
      },
      {
        "events": "eb708ccd923a0636c4122aef4cae46ae4b1ddd50d145a77a58955899d92b09ec",
        "mode": "eagle",
        "replay": "16a34dc65ed5ebc36964877c570831127ef1d6bf68eec05283495c331de27b5c",
        "state": "df1555322605777805b4b30150f7ecd99b50ac01fd10e659f3657e403cddf94c",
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
        "events": "3101eaef47cd1f2c55a00d499f13268ce5227b7f9434fdc3e134c8497113f1d4",
        "name": "额外续形与同源刷新",
        "replay": "8df80628ba3347b116964b5aba2e88c48eeba2cdc2215b008a6a925a36372e22",
        "state": "131302ca163d9f29a82fa14bbc41f98c70168f470e19ac3355899745729d9a93",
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
  const damage = (def: number) => Math.floor(1000 - def + level + 20);
  expect(hits).toEqual([damage(firstDef), ...Array(count - 1).fill(damage(skill === SKILL.RageEagle ? 100 : 95))]);
});

it.each([59, 60])('心法 %i 级的连环击逐段衰减，附伤只取心法等级', level => {
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate >= 1);
  const { battle } = xiaoyueBattle({ level });
  playRound(battle, cast(SKILL.ChainStrike), { t0: { type: 'attack', target: 's' } });
  const hits = battle.log().flatMap(e => e.type === 'damage' && e.sourceId === 's' ? [e.amount] : []);
  const factors = [1, 0.82, 0.67, 0.55, 0.45, 0.37].slice(0, level < 60 ? 5 : 6);
  expect(hits).toEqual(factors.map(k => Math.floor((1000 - 95 + level) * k)));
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
