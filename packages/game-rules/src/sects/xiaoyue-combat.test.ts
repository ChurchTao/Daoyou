import { isResting, removeStatusInstances, statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { createBattle, effectiveAttrs, isStanding, restoreBattle, SeededRng } from '@daoyou/combat-core';
import type { Command, Unit } from '@daoyou/combat-core/types';
import { XIAOYUE_PATH_ID as PATH, XIAOYUE_SKILL_ID as SKILL, XIAOYUE_STATUS_ID as STATUS,
  XIAOYUE_V6_DEFINITION as definition } from '@daoyou/game-content/sects/xiaoyue';
import { afterEach, expect, it, vi } from 'vitest';
import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
import { automaticCommands } from '../combat/auto.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';
import { cast, playRound, xiaoyueBattle } from './xiaoyue-fixtures.js';

it('倒地保留兽形剩余回合，猎禽和莽兽清空，狂袭减半，复活后可直接狮搏', () => {
  const { input } = xiaoyueBattle({ extraUnits: [
    { id: 'ally', name: '队友', kind: 'player', side: 0, skills: ['revive'], attrs: { hp: 1000, maxHp: 1000 } },
  ] });
  input.skills.push({ id: 'revive', name: '复活', tags: ['support'], targeting: { side: 'ally', includeDowned: true },
    effects: [{ type: 'revive', hp: 1000 }] });
  const battle = createBattle(input);
  const owner = battle.unit('s');
  const status = (id: string) => statusesOf(owner).find(s => s.id === id);
  owner.attrs.hp = 1;
  battle.unit('t0').attrs.physicalAtk = 1000;
  for (const id of [STATUS.Hunt, STATUS.Wild, STATUS.Raid, STATUS.Raid, STATUS.Raid]) battle.applyStatus('s', id, 1);
  playRound(battle, undefined, { t0: { type: 'attack', target: 's' } });
  expect(owner.flags.downed).toBe(true);
  expect(status(STATUS.Transform)?.remainingRounds).toBe(5);
  expect(status(STATUS.Hunt)).toBeUndefined();
  expect(status(STATUS.Wild)).toBeUndefined();
  expect(status(STATUS.Raid)?.stacks).toBe(1);
  playRound(battle, undefined, { ally: cast('revive', 's') });
  expect(owner.flags.downed).toBe(false);
  expect(status(STATUS.Transform)?.remainingRounds).toBe(4);
  const hp = battle.unit('t0').attrs.hp;
  playRound(battle, cast(SKILL.LionStrike));
  expect(battle.unit('t0').attrs.hp).toBeLessThan(hp);
});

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
      if (mode === 'furious-rest') battle.applyStatus('s', 'xiaoyue.status.rest', 1);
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
        "events": "a2d113efc6dd33e800b11d114d95f31db77793ac3e0b70b55306586b09626198",
        "mode": "sole",
        "replay": "d023377816549c7263ac06d80c3a4545a0a496d5baf03f9b7ba13353b9dc035b",
        "state": "6b14831daef83070b1215758bd59bb4c2b3d11918aaf9d69650bd33d868799bd",
      },
      {
        "events": "2ddd0115558475f0d71555a8944e6ac1435a8ca40f503df6d2a3aecc4f2423bf",
        "mode": "sole-team",
        "replay": "d023377816549c7263ac06d80c3a4545a0a496d5baf03f9b7ba13353b9dc035b",
        "state": "18db3222f7a162a1a5006e2900a1f8275b0e46679ae72edffac2028d7c0ee3d1",
      },
      {
        "events": "2bb376805a2ae28641377d4ff1118abaa5866ae6a3a3d7c4fe8efb2cc6238df4",
        "mode": "furious",
        "replay": "553b9c72e08d44c0906dfbd3b4ad936c6d110ee1111ef26e9c324c33b881a113",
        "state": "37b2dafc79dcad06cfee140d4f9449c3818f43cdf0c2cbd4fb8cf70be47cf3ce",
      },
      {
        "events": "b1aca5bafcdebb9facd840da8c3c3b05ef50a4902e661718af2254697b2cd1e8",
        "mode": "furious-rest",
        "replay": "c3e78be0cea6c4e00572677ce88c3882d65f91b6f6d19b4b66e29bbdc6d96faa",
        "state": "e9b70dcab089b7333f07bcde1634292b1b6a51b59052f63688c1cf21c04ead51",
      },
      {
        "events": "c8739c4c65282cfada53d8aa0337539a78da373352be0e6ca5878c99703e2819",
        "mode": "down",
        "replay": "3c53db17b9fd1934ebd0d935ba67d65bb1fe356279bbb996ea9b75c081d22288",
        "state": "5902bf50a83d8d3d18c499add8a8c7ff547715d6e4cbbf222e60cc80b03655c3",
      },
      {
        "events": "cbf31fda58e2ff0874f0c85b01b1e52b6ddb07baca53cbb29b12e3f7c207bcbe",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "490f51e0fc6a4bd43d871ca11e1ab86b26fcaa36b2eb7af44cb34f72e2e7f4db",
      },
      {
        "events": "563d3e2c53b44ac7f4b1361935527d75ac6d4422d8c2fd5149df2411696d3ab4",
        "mode": "wild",
        "replay": "2142390d4d846093ea11d1c94d96b69ee21caf5221157363248a919b472bdc06",
        "state": "3b553e6ebcf9d6e92017b2523126052bc8248d47f0604e3f6d02f5921a04d242",
      },
      {
        "events": "37838f3bcdee0464155b3eef3dde99f4420b21680df4ea57099e236a722a3cea",
        "mode": "elephant",
        "replay": "c88a3aef3679243fe88fdf1028a9d41f283bc9df35abf1fd0e83679f5615959b",
        "state": "ad04acea247456f5913b7d96f21383ca95b60e50c05f0be0f299737d6509031b",
      },
      {
        "events": "37838f3bcdee0464155b3eef3dde99f4420b21680df4ea57099e236a722a3cea",
        "mode": "elephant-blocked",
        "replay": "c88a3aef3679243fe88fdf1028a9d41f283bc9df35abf1fd0e83679f5615959b",
        "state": "13bb69f3399eb9870de935569e852d00d5574a5cc4256e2a0e57392baa498225",
      },
      {
        "events": "15ebddf087bd6f50563858a25b5d512ea93e0b64bc71060885ffbdfd149afd09",
        "mode": "chain",
        "replay": "e3b8b7ba3c93a83cc93a781139dc3ca8b45da4df63aca8858cb20f47ee656a73",
        "state": "e8612348480882ba59798365529e4efe092f9e4f45b89830c2b42cffa8fc9037",
      },
      {
        "events": "96ece3ff1791ea04fa053ebfd524c57660dfc18e2ccf64b2ff5120e85f60c28e",
        "mode": "chain-plain",
        "replay": "66889bd6732b8a09012417072acffb8134a3d22d9dbf67913c7a3383cdb1c6ba",
        "state": "0ffbca94e12d6ce5c0c3edf4cd8b87099b93978be85314dd90255c8e88948460",
      },
      {
        "events": "9f8fc320fcfe0dde4336f3ac7ae26103206ed0a55f28efa50bd1c7973539cca3",
        "mode": "hunt",
        "replay": "18fd124eda9155b3e9b8478651150aeb481a60a090c27cbdb5c20a2f0a37cb14",
        "state": "5fa957dbe1af0a5795d067554629b3c6cc2c57705ef5ea762678b2c0cc71b224",
      },
      {
        "events": "cb30c2c09164dc8285b31fb83fc3d6710c6e64aedb8e5bbe4be8ecd579d5ed1b",
        "mode": "follow",
        "replay": "55a88bf854e80fb8dbecb641547346ae592c40d980e7b346fce6f0c5abdccd51",
        "state": "87d2ae0ed9a8dfb21fdf42c042f41c0311cec3261a42dd02e378594aa97eeb67",
      },
      {
        "events": "b4ad15852c81ab106b685c462a2f31d1530ff561478d48bafb2d143329ab90a1",
        "mode": "follow-lifesteal",
        "replay": "0d7e68ef1b89baaa5428e1e3d88e6c35f88f2dfe9444d992d2cf95e1709fc070",
        "state": "d1ec15dd473d0b1b0ff5bceef1e498c2e4213f2df80c6bd723a1051833eeb1d2",
      },
      {
        "events": "c82c85f5bab672bb58828e7399f9196a51b2007bb754fa5225ad9096f85e44da",
        "mode": "sky",
        "replay": "abb1bf62f4cd75f0aaf59adbabbdf71f19b377212ae96aada870d4467b06e544",
        "state": "8e3425bc4a2e6eaf06953b1cc3ee1031ae196111ae4b9358d03c021a32bdf350",
      },
      {
        "events": "dfafb937c62b5ec6b978e18e513c5831bb5abe49099b487e88e97783f109cd64",
        "mode": "greed",
        "replay": "8c80a3608bf67ae57134359920ddd6f620fb30dbefe41ece1e24760b30a4fc74",
        "state": "47e06c3a26bc4ae0418974f2872adac1245dfeebc3f02c7070d59de12c0f30b0",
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
        "events": "03261fc06c4dd380b4780a639ede5470dda63075da41726133a23974aeecf20b",
        "mode": "protect",
        "replay": "d939077d945a22927b7a8517f42095f2ab1c698ab326968cf64f5c16180daa16",
        "state": "4fa36aac0be0e02f5536817c49646fea4eec0b11a70d3093680ff08f5bccd895",
      },
      {
        "events": "00f3a4e09fa13aa31f8de921ce3782b7d3ea2dd81de0c87696d4e12c7156b506",
        "mode": "miss",
        "replay": "57d98f68b1ef795e8c8a61b14f1fe07bd0c0393c69b013209dab81ec438b9ce1",
        "state": "53ae8245da377a00fa2a7451f4aa54e6f841aacb44edf1d6049a87beaad29b3f",
      },
      {
        "events": "fa916ea206111c30d3e31f3a0179d9159401559eb4179eeb6a6fe06b32a75523",
        "mode": "petStrike",
        "replay": "b9f59a7d2136ac3ecfc6a1d92107d35dee010155f96acb7416a3be3d7e599006",
        "state": "46a8e1aa47451480f0cfd81652cddd339a569b3115f43466b051f2d76719fb8c",
      },
      {
        "events": "8f0c77fe14e503ebae080b2d0028eab789eca89ab3e6093ae57e2c21bded3297",
        "mode": "spell",
        "replay": "480d9c19e86314188446a86317819bcc91ba3b3d2c53329142a3d5ff01a14241",
        "state": "f56328ff611f5f1cf1e9f5b9f4d99db5ef3dc624a2b9604206f3b678dc574d07",
      },
      {
        "events": "4cb76d142fcbfb2492d1ce8b0dad62e8c14d77280100ebb4c63f2e9578ae80c5",
        "mode": "physical",
        "replay": "d9cf99b320f60f42f557a0faaa3b192fc169fccf71ebb31dc147926cf448d9e1",
        "state": "198344a6d105753b9a669f28f7b069faa6fae7a02012c3572f909e836e352e47",
      },
      {
        "events": "90cedcc5e67c05399c041287f3355158fb18ffc2b239585a503da3233b25ec3c",
        "mode": "heal",
        "replay": "d34cb4ff10abfc80349d75ed21ea0575d197be282d51d5fa54805602147030cb",
        "state": "42a171f318647e03141c0ae2a39ff150784e3d2c2f301ddd0e75ef6526fc3f20",
      },
      {
        "events": "308d7b18a4d1aa48a141c5f712d5dcd4be4987ae50969adda11a206b07191c78",
        "mode": "eagle",
        "replay": "f392668ece1eedb9e80ed0d77cf6da646085b9e16e7ce3d977d503c46f7e2816",
        "state": "15e6b85936d3ebeb3ccb07cdcbc95226dd8303347cf125c3b6b72998618376a0",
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
        "events": "a1ef68385c71f26a59a8d235fde96e5e7afc322275ccc6c5d4c15eb7cf62b182",
        "name": "开场及五次主动续形",
        "replay": "4278984aed93d5da78fe9162e0265f921f0373575d82966ab0e81ce079aee98e",
        "state": "ecbaaac4f8c4e9c735b23d5cc9fc2012d6447452095bf7027f419d46a7f540b4",
      },
      {
        "events": "736db8d4d6fa54afbf2c47ad0e38a93d8f54e561c82d1997c6cb742f59892599",
        "name": "额外续形与同源刷新",
        "replay": "c8747ee177c7555bdb582fb46f310242e66d9347148b0f1fbbba8a30440426d4",
        "state": "d5a7e34e9279af6f161b9acfda472391876ebeaa2d2f53f5d237fcfd15acf657",
      },
      {
        "events": "f601be418fa495166192192b7db5d11e83c7e5e071b830236d767c53905bc045",
        "name": "兽形自然解除时同步卸甲",
        "replay": "c6df3ab68e7d5f6598c9a98176e07855ea0100848f7e4d034b09a450c548989d",
        "state": "38911d03d596f1227fb4130cd37e61eb74feb81fb78829755eae1fd89772ba37",
      },
      {
        "events": "5a840a04d322d2b6e1c09c4a4b911908db5c6a4136efe1bffc8ef22a37a1fbd7",
        "name": "异源低量刷新及人物战意",
        "replay": "9a698bb2534c3a204b36761a9f70102063150f5b442f7acbfec1a31d8139c9ef",
        "state": "1650494279805e42a3220a3cb466a83b5542471f0ee5123975c519ffed491202",
      },
      {
        "events": "2f8d23218e50418025fa13d53dd911b924bcccc7fe5ccda31cf99e5c255e3e78",
        "name": "灵兽养息末跳无战意",
        "replay": "92ac54a20c175eb96fd7371dc9f2daba6d829581ca65625b4404a34993540715",
        "state": "797623d4d6e114063922a2b7f11ae534075ac2256ad1bb4c869869c1d3253aa7",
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
  expect(isResting(player)).toBeFalsy();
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
  expect(statusesOf(battle.unit('s'))).toMatchObject([{ kind: 'rest', remainingRounds: 1 }]);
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
    statusDefs: input.statusDefs, strategies: { s: freezeAutoV2(pathId) },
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
