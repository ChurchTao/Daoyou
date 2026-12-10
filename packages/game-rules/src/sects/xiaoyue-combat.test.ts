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
      effects: [{ type: 'fixedHit', power: 700, targetHpFraction: { basis: 'current', ratio: 1 } }] });
    let battle = createBattle(input);
    const owner = battle.unit('s');
    const transform = owner.statuses.find(status => status.id === STATUS.Transform)!;
    if (mode.startsWith('furious')) {
      transform.remainingRounds = 2;
      owner.flags.skipNextAction = mode === 'furious-rest';
    }
    if (mode.startsWith('down') || mode === 'follow-lifesteal') {
      const pool = input.skills.find(skill => skill.id === SKILL.Transform)!.passiveBorrowing!;
      (owner.combatFacts ??= {})[pool.factKey + ':beast.lifesteal'] = 1;
      owner.passives.push('beast.lifesteal');
    }
    if (mode.startsWith('down')) {
      owner.attrs.hp = 30;
      for (let index = 0; index < (mode === 'down' ? 3 : 1); index++) battle.applyStatus('s', STATUS.Raid, 1);
      if (mode === 'down-plain') owner.statuses = owner.statuses.filter(status => status.id !== STATUS.Transform);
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
        "events": "4c1ff9e560750e7f1805de64c25e45d3e574ccf8ca0096504df127dfcf8dedda",
        "mode": "sole",
        "replay": "c7af1e4565937942eca95806cab9adf04e553ae8acb01fb220986347cfb84175",
        "state": "8c1347a8a4060b9c8ed808a1637299026ad3b6b255cad9f7d52a3cdba02c7869",
      },
      {
        "events": "8efd1002b87d139e50c2960ba1b335641335a729bdc21b9df3913fcd911f75f7",
        "mode": "sole-team",
        "replay": "c7af1e4565937942eca95806cab9adf04e553ae8acb01fb220986347cfb84175",
        "state": "2475bd9f5ec1833b72a77b7d5be4a850809b44048203d534370e79a5caed6095",
      },
      {
        "events": "73d72822366d8b085f122f992b24cd78b779d2a44b066f8729168a1e79be233b",
        "mode": "furious",
        "replay": "c275b8409ca456e9e3f0e4f66a15d97a50f466a04a3381ab797cbc3fb84ee5dd",
        "state": "c01a5b5a943d24cb9425141d0490db6db5cb88ffc96ce4bf547b060a3477c419",
      },
      {
        "events": "5e9f09734f23ed95051579f1ea15b3e668f24cbd87ed268c3ca97dd93fa96a2a",
        "mode": "furious-rest",
        "replay": "c275b8409ca456e9e3f0e4f66a15d97a50f466a04a3381ab797cbc3fb84ee5dd",
        "state": "1dbe3c4ef2c4f314fa1047f8e6188dee534a97c1260e40b37a97d15775ff9089",
      },
      {
        "events": "579e833e08b84a0f98631c624b6163f667983da0612371572141ed88dd2cfcca",
        "mode": "down",
        "replay": "4c02eb32ff288eb9b36549ea1feafb756b7a90c51b0fecb98130efa08d64693f",
        "state": "07b0766f563ee98d0a223d33c68a91c5df59f92043f639081a2800f53220796d",
      },
      {
        "events": "46cac506b1b16c6b035010af4e992093966342cff1b9e95db5597a9dd9633574",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "fda6990ea9d24ff8c07252103c77edd2cfa41312222a98086d08b74d48a4930f",
      },
      {
        "events": "7fb55e546a437ff8ec111d309b12156ca7a178f0b12afceece83149384a89ee2",
        "mode": "wild",
        "replay": "9a2bec5e3d517a32b80700cc8430e6281933d014b39b089bd41244aacf7f0378",
        "state": "a4d158c004ff33eb5b668bcbec74697fc4fedaf36a008e99550eccb6f38d5dce",
      },
      {
        "events": "459fb357045e54492a113ba8a19b254156d9a26a0d0e8425195c5086c192251a",
        "mode": "elephant",
        "replay": "720423b964fa93eff86cc3a2474d919257368c54f9118c15ea74c58aa9dc3c10",
        "state": "bae017b980f3109e5e960689b2cde63a5e719e163c53d902c462273d58feca5f",
      },
      {
        "events": "459fb357045e54492a113ba8a19b254156d9a26a0d0e8425195c5086c192251a",
        "mode": "elephant-blocked",
        "replay": "720423b964fa93eff86cc3a2474d919257368c54f9118c15ea74c58aa9dc3c10",
        "state": "c644382051b27e79fbdcf8e3dbed5e81ff1219d81f221d4d44d73c6f903ed7b3",
      },
      {
        "events": "c61d3221eb372de3707c3f705db2bb7e0eb81a3a514b4031a9d1d787b2efcef6",
        "mode": "chain",
        "replay": "a5add561b13c0ced138d509e8346533da8d0a38f178e87455dc3823410cad98d",
        "state": "ce5a2dbdd62d70045bb125c7e29b85c955704ba59643151281891ae588369337",
      },
      {
        "events": "0977371583ddc0a11778873b2af56578fecb68289d05c3904a8bb20037355fcf",
        "mode": "chain-plain",
        "replay": "725a3b0925eba11b1a922a9a311b5384a537342fe977b1ff1d1ccd48903d8864",
        "state": "dbb801cd4757752184bb5152f1177daf061e2b6cc3afda892140b23ee005a825",
      },
      {
        "events": "9fa798a8dc308e8b98f03d1c9fcfed5bebc94badba04004d4355e04a1253650c",
        "mode": "hunt",
        "replay": "e227a54e1ed08b7df79d7a6510c221d8e6a56da4218e016cfbea4b548b1984e2",
        "state": "78ed7b614938d7495960a79c4d4fc807067da7b32c972b1fdbbb1afa45416e9e",
      },
      {
        "events": "b46602db021925d3d9e0f81f574270c32fe25a680cc0ca47591fd20617cd1033",
        "mode": "follow",
        "replay": "566528194c1595411a46857505bc974ede32f28392c1b4f8e4086ebe962695c5",
        "state": "7362df8ae9ef0ea178b350821f51c9a8336fc025e916b9490d974ad757d3c1da",
      },
      {
        "events": "411ba71a69018c2018dff2e19aa23be65f99fcc4bb21bfb25e25a88706e679f7",
        "mode": "follow-lifesteal",
        "replay": "853a2d44f866bfd3bd7b23b226919e07a0ce308d9f3a79b096a93d8631bc1554",
        "state": "a5108ef918d660a7c31c8ecaa98b87550797a8541ce083c54d8b87697d48d85a",
      },
      {
        "events": "1b7df27b9d9955a5c42f3690be4aa6325d994210da7a4de2ba7fcba2fc514601",
        "mode": "sky",
        "replay": "a04cb4fed6189d166fa387d47a1889f545bc80de075865f93b1143cf2c469c2d",
        "state": "5522e272e1a42344e0a1d6ccdeb789c440c712692e165d148595479be35e5a08",
      },
      {
        "events": "13c13bfcc8140b68ca9e4f8083d1607d274aa72b93467fb6abeda4fabb2d5125",
        "mode": "greed",
        "replay": "4426f50f57156230d51e0ae889442855ee216681895f7d1030a2790f362a41ee",
        "state": "d0c52b067517e65bec3a2a6d5c288d36dd6258de05f8390fbaeee8cbe85fc0f1",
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
        effects: [{ type: 'physicalHit', hits: 2, power: 200, checkHit: true }] },
      { id: 'test.magic', name: '法术', tags: ['spell'], targeting: { side: 'enemy' },
        effects: [{ type: 'spellHit', power: 500 }] },
      { id: 'test.heal', name: '治疗', tags: ['support'], targeting: { side: 'ally' },
        effects: [{ type: 'heal', power: 700, includeHealPower: false }] });
    input.units.find(unit => unit.id === 'attacker')!.skills = ['test.multihit'];
    input.units.find(unit => unit.id === 'pet')!.skills = ['test.multihit'];
    input.units.find(unit => unit.id === 'foe-pet')!.skills = ['test.magic'];
    input.units.find(unit => unit.id === 'ally')!.skills = ['test.heal'];
    if (mode === 'miss') input.ruleset.formulas = { ...input.ruleset.formulas, physicalHitChance: () => 0 };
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
      play({ attacker: cast('test.multihit', 's') });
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
        "events": "e2c5753226e46f54c8998e3b675a99355da8650209295e6312d11a5ba5731130",
        "mode": "protect",
        "replay": "7673fa3ec850d90d1c443e19b3970634feea682e2a5ec744ea37c322f5803326",
        "state": "fb99e2b837f0b958952da6544a092ef0156f2559df822bda77ef8386d954d6d9",
      },
      {
        "events": "1e79051ebb43b0406b825d5a18b2998c507b16425ece58469bb944dcff9fbc3c",
        "mode": "miss",
        "replay": "d67490e95beaa17eab9a4e58e51a4a7baac7fb64876581bffdca774f2ca2125d",
        "state": "786d0583202129d52c35c644281ab3907343b00c00d6cca559f890781d30b9ad",
      },
      {
        "events": "ad27573a6489cca5fb3fc698b9112f3d8b6660c4ded8b9034263ac1eb35ee812",
        "mode": "petStrike",
        "replay": "23cad560da511cd5bd7316641e4dc2340baecb11ca2c9c8e7a036b3d7ceedbb3",
        "state": "7bd1e83f0c71466a527e21de62200975f4699e102c4265e48fcdb3b79b738b18",
      },
      {
        "events": "20e6e20da5820e84a223aba46c9601994ca7ffaabf03ae4f9bf2f57b919d64d3",
        "mode": "spell",
        "replay": "d1304cee3a4bacdd68271af5d391bf539a7dac298b87cc83fb627f69c6d877ec",
        "state": "4a06ca08fdee996899fd96a3cfdb76243b818280ccc8c6f360241d5497989438",
      },
      {
        "events": "14c4f785403831b01ab4b354aaa6a75fb8a89ad45a248fa47368049ec64f508b",
        "mode": "physical",
        "replay": "d9d5020e00856d84aa6ef0d364aaac6cc2f2151306e779c898e5df12694124e3",
        "state": "ba070aa8dc5bde0fd66ea345cfe54bdd3dad615845b301d7758a55cd52250834",
      },
      {
        "events": "4495abb254bdd17613b70a52a34eee4df788eee642193b4913a0cb59477c0f1b",
        "mode": "heal",
        "replay": "9992a40868fd4827e316aaf2268d69cfeb695909fe5b5ca3e21de2e4f8768481",
        "state": "c86212329f6ddddfb138f354729fbe85cfe94429a00eb1e1f3ab30a4e606baf5",
      },
      {
        "events": "b4b24dc9ce6807fda60b7bbb83197ed596ed0b14239ebb42b54775f1f44611ee",
        "mode": "eagle",
        "replay": "38b9fc410335857534da3fca1ff295703437d0b8cd07e0e2920a64c8dc6c28d7",
        "state": "d9d2a05ba1857cf8717d2119a38ee96ab9071eb84789e6c0215ac361199f2519",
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
      expect(battle.unit('s').statuses.find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(9);
    } else if (kind === 'unbound' || kind === 'expire') {
      for (let index = 0; index < 5; index++) play();
      play({ s: cast(SKILL.DemonUnbound, 's') });
      if (kind === 'unbound') {
        play({ s: cast(SKILL.DemonUnbound, 's') });
        expect(effectiveAttrs(battle.unit('s')).physicalDef).toBe(90);
        play({ s: cast(SKILL.LionStrike) });
      } else for (let index = 0; index < 6; index++) play();
      expect(battle.unit('s').statuses.some(status => status.id === STATUS.Unbound)).toBe(false);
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
        "events": "b6ddb0764b647eca90eab85acf66e47d2f6683e6aaf339cb585fa4a0ee6ca5a0",
        "name": "开场及五次主动续形",
        "replay": "0e46086e862e8649bed2bb36d779c16950d8e8a88f87a16f990076ebe84798b9",
        "state": "f331b55bdc73ef61bc4532ebbc371069e2a5638b7adb7904f04e110e9d5a9c20",
      },
      {
        "events": "6797694bdf1ba1ab8c205f2b35a0e50448de4b59dc1a0f635c4b6eb5aa1fa0a0",
        "name": "额外续形与同源刷新",
        "replay": "9439c2c9b7e9b79d1ee4e583a3626bbbc83ba8e0b2c6f405e963f8c4b052759c",
        "state": "b21eaeb10751657bcb0c6abb41a1435b1dd0c00dd132b66522636f6c308d5493",
      },
      {
        "events": "b76a208e235cc088a6b93d65a757854d509c3c27a6caa01e8bb1fe1ee7e51ccf",
        "name": "兽形自然解除时同步卸甲",
        "replay": "d8574dadcf0808ef6f15d4a2a83835cf10837d3188c99635cd822d9dec81a844",
        "state": "1d7c09bccd24d333bade6278e59ce25f1a4740b023e2a73a7dff4ba2967bdae5",
      },
      {
        "events": "07bff7e9943d4a6c7b30d4719707aa6903a76857124753359d5c50d8504bac96",
        "name": "异源低量刷新及人物战意",
        "replay": "32516be4f1d77847466abc26073752176991fb8716e9687b1093f247125dc6ee",
        "state": "d5773089c4734ffab4f51ef5d71ed9600a731408a5033b982256ff01a2b01199",
      },
      {
        "events": "e212390e9810c2cf8373504bafe811ac31d41cfedde6abe3a0a1ce5e13aad432",
        "name": "灵兽养息末跳无战意",
        "replay": "1d85865930d7f9152ce971d1706799aa0ef834921dc3547e840c97ffa8769a26",
        "state": "223cf6a39e736758920856488a25161dbc416479a46ebed386966904556647dc",
      },
    ]
  `);
});

it('一级免费进兽形，耗尽后同一神通报价和实际动作都改为60法力兽形', () => {
  const { battle } = xiaoyueBattle({ level: 1 });
  const query = () => battle.queryCommands('s').skills.find(skill => skill.skillId === SKILL.LionStrike);
  expect(query()?.costs.mp).toBe(80);
  expect(battle.unit('s').statuses.find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(6);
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
  expect(player.statuses.find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(5);
  expect(battle.log().filter(event => event.type === 'actionStart' && event.unitId === 's').at(-1)).toMatchObject({
    command: { skillId: SKILL.Transform, targets: ['s'] },
  });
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
    expect(player.statuses.some(status => status.id === STATUS.Transform)).toBe(false);
  }
});

it('镇形保持兽形且硬控跨当轮和下一轮，养息可指向队友并暂停一次兽形扣时', () => {
  const { battle } = xiaoyueBattle({ level: 60 });
  const player = battle.unit('s');
  playRound(battle, cast(SKILL.ElephantSeal));
  expect(player.statuses.find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(5);
  expect(effectiveAttrs(player).speed).toBe(500);
  expect(battle.unit('t0').statuses.find(status => status.id === STATUS.Seal)?.remainingRounds).toBe(1);
  playRound(battle);
  expect(battle.unit('t0').statuses.some(status => status.id === STATUS.Seal)).toBe(false);
  battle.unit('pet').attrs.mp = 0;
  battle.unit('pet').attrs.maxMp = 1000;
  playRound(battle, cast(SKILL.ManaBreath, 'pet'));
  expect(player.attrs.hp).toBe(9500);
  expect(player.statuses.find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(4);
  for (let i = 0; i < 3; i++) playRound(battle);
  expect(battle.unit('pet').attrs.mp).toBe(200);
  expect(battle.unit('pet').statuses.some(status => status.id === STATUS.Breath)).toBe(false);
});

it('绝技无需兽形，按实际绝技档加目标，实扣共享战意并进入休息', () => {
  const { battle } = xiaoyueBattle({ level: 120, enemyCount: 8 });
  battle.unit('s').statuses = [];
  const quote = battle.queryCommands('s').skills.find(skill => skill.skillId === SKILL.RageEagle);
  expect(quote).toMatchObject({ targetCount: 8, canExecuteNow: true, costs: { mp: 0, resources: [{ amount: 130 }] } });
  playRound(battle, cast(SKILL.RageEagle));
  expect(battle.log().filter(event => event.type === 'damage' && event.sourceId === 's')).toHaveLength(8);
  expect(battle.unit('s').resources[0].current).toBe(0);
  expect(battle.unit('s').flags.skipNextAction).toBe(true);
  expect(battle.unit('s').statuses).toHaveLength(0);
});

it('狮搏和镇形的物攻倍率与心法附伤在扣防前进入共享公式', () => {
  const { battle, input } = xiaoyueBattle({ level: 60 });
  const seen: number[][] = [];
  const formulas = input.ruleset.formulas;
  const baseDamage = formulas.baseDamage;
  formulas.baseDamage = detail => {
    if (detail.source.id === 's') seen.push([detail.source.attrs.physicalAtk, detail.target.attrs.physicalDef, detail.power]);
    return baseDamage(detail);
  };
  playRound(battle, cast(SKILL.LionStrike));
  playRound(battle, cast(SKILL.ElephantSeal));
  expect(seen).toEqual([[1210, 95, 0], [960, 95, 0]]);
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
    effects: [{ type: 'fixedHit', power: 20000 }] });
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
