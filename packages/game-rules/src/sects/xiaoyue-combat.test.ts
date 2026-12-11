import { storeMemory } from '@daoyou/combat-core/memory';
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
      effects: [{ type: 'strike', kind: 'fixed', power: 700, targetHpFraction: { basis: 'current', ratio: 1 } }] });
    let battle = createBattle(input);
    const owner = battle.unit('s');
    const transform = statusesOf(owner).find(status => status.id === STATUS.Transform)!;
    if (mode.startsWith('furious')) {
      transform.remainingRounds = 2;
      owner.flags.skipNextAction = mode === 'furious-rest';
    }
    if (mode.startsWith('down') || mode === 'follow-lifesteal') {
      const pool = input.skills.find(skill => skill.id === SKILL.Transform)!.passiveBorrowing!;
      storeMemory(owner, pool.factKey, true, 1, 'battle', 'beast.lifesteal');
      owner.passives.push('beast.lifesteal');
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
        "events": "3437f88db5accb833703b641146a7a2c74b1b297d1ad6289ed49c268b5ccf533",
        "mode": "sole",
        "replay": "c7af1e4565937942eca95806cab9adf04e553ae8acb01fb220986347cfb84175",
        "state": "1d844419304180b3eecedc549cab443557d0200054cfbe97be1b5f3bdd4f3bb0",
      },
      {
        "events": "13b873ca0c4896aa967606e72a6ecbef9c7836d3e835d74f8a5e696c51edcfd5",
        "mode": "sole-team",
        "replay": "c7af1e4565937942eca95806cab9adf04e553ae8acb01fb220986347cfb84175",
        "state": "bdc1aa617fbe68d21aaabb5d8a612a1d39427081307bcf8b7d1e39f549321bbc",
      },
      {
        "events": "45084e14a7357a725f0042ade5836a8969bfb29811483d3520302d5af3ddeb8b",
        "mode": "furious",
        "replay": "c275b8409ca456e9e3f0e4f66a15d97a50f466a04a3381ab797cbc3fb84ee5dd",
        "state": "8d9c8c56168a155ecea8d97a4b8491f7876c04fa64a2b5838d7c9169a3b69408",
      },
      {
        "events": "981dff07e55180e99a09dfb11da7101b610d082ea55e3bd842029cc912d341a4",
        "mode": "furious-rest",
        "replay": "c275b8409ca456e9e3f0e4f66a15d97a50f466a04a3381ab797cbc3fb84ee5dd",
        "state": "3f3ee2257c5251778d27b536ff73dc84c678905036366e06f1f824b6bf810140",
      },
      {
        "events": "13e0c55276f5b6631d05c5a8bbba74187da4a2b73a75320a83b4b48fca15a287",
        "mode": "down",
        "replay": "4c02eb32ff288eb9b36549ea1feafb756b7a90c51b0fecb98130efa08d64693f",
        "state": "353ccf0041d640fa17153b054b0e036b99aba80411afb35cfea5f8dfeb878f11",
      },
      {
        "events": "5eb2a152cd37be387547856dd82b72cf4fd60f989bf27f1694dd49f82de967f7",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "a18f66b5d21a147a423dc26c5401a2bbd8d7964074447b5ebf1ca83e670461f0",
      },
      {
        "events": "a5cb3ebfc34fb1a9bed27366873205634eccf442ddce8be6bd577f4770f77bc8",
        "mode": "wild",
        "replay": "9a2bec5e3d517a32b80700cc8430e6281933d014b39b089bd41244aacf7f0378",
        "state": "12618902bbd11d5bcefbfe44d65422bda1a80535285eda65f40966751464099b",
      },
      {
        "events": "ef3d3432706981d7084999e0c52b493b859e17febfc49b544d583448e9fcbe11",
        "mode": "elephant",
        "replay": "720423b964fa93eff86cc3a2474d919257368c54f9118c15ea74c58aa9dc3c10",
        "state": "f75d22cc931884cc8db41ed5c6afa0025a5ac9981e1fb964e56ddd124d9c4675",
      },
      {
        "events": "ef3d3432706981d7084999e0c52b493b859e17febfc49b544d583448e9fcbe11",
        "mode": "elephant-blocked",
        "replay": "720423b964fa93eff86cc3a2474d919257368c54f9118c15ea74c58aa9dc3c10",
        "state": "2d49b3dbc576c48d1dcd291669228a3cf86a262045f108d20a6237f11e370ba6",
      },
      {
        "events": "40838a3a88fac2b64da441acbb825a4f6492f232f2c679a6443ffea16921a098",
        "mode": "chain",
        "replay": "a5add561b13c0ced138d509e8346533da8d0a38f178e87455dc3823410cad98d",
        "state": "c7a880050dfa8e42f2fa2e1a7f6cfe72b1f8a56d463ae4c7d5b3608d6195e125",
      },
      {
        "events": "a6981c2c0e54639a0019e429c7adddc933d689996de181af14722caeacc03fc8",
        "mode": "chain-plain",
        "replay": "725a3b0925eba11b1a922a9a311b5384a537342fe977b1ff1d1ccd48903d8864",
        "state": "79e57f5b7b98c153302e44c72e3450f09b7339e5038e5d79c314adacc654a335",
      },
      {
        "events": "25f18b069777b9f24ede590bec49fc0522939b367d469bb20cf8cd87763dc5c0",
        "mode": "hunt",
        "replay": "e227a54e1ed08b7df79d7a6510c221d8e6a56da4218e016cfbea4b548b1984e2",
        "state": "d30a3276ac5c134514d556ce3021306c4f8ab6abbd7912a5318d913a273d10ef",
      },
      {
        "events": "ea9173fded7285dfe48714596d2eabe446ef91604e2f5c499fed536a18c43833",
        "mode": "follow",
        "replay": "566528194c1595411a46857505bc974ede32f28392c1b4f8e4086ebe962695c5",
        "state": "a9bc5ae1b910744f9d12b2768d5087bd18bc6b27610c9c67f7df9331649997d9",
      },
      {
        "events": "94c8ff94c3c1d13f949ea278314207471c63ce42564b9240b19babefbb661dbf",
        "mode": "follow-lifesteal",
        "replay": "853a2d44f866bfd3bd7b23b226919e07a0ce308d9f3a79b096a93d8631bc1554",
        "state": "0b805b81e2f9fcfcc7fc7056dab65f11f16c02c39b1176e8becd7b65e5c446c8",
      },
      {
        "events": "37d57e6e6bc8021b93e33909d442b6754cee1094d7c83546848c359d3cf1870b",
        "mode": "sky",
        "replay": "a04cb4fed6189d166fa387d47a1889f545bc80de075865f93b1143cf2c469c2d",
        "state": "2f1a1cca48bb4a466c598aca82d47a4793dc7aa27de88bb5d1ee6001f4294364",
      },
      {
        "events": "677f3ead3ef6a5fa7824d9cde75bb4340a1cfa1f17042a25c01a16704b48cdd0",
        "mode": "greed",
        "replay": "4426f50f57156230d51e0ae889442855ee216681895f7d1030a2790f362a41ee",
        "state": "90500b22f26acb8082f34d55702d24778e337bb6387de461d560632a83379a84",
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
        effects: [{ type: 'strike', kind: 'physical', hits: 2, power: 200, checkHit: true }] },
      { id: 'test.magic', name: '法术', tags: ['spell'], targeting: { side: 'enemy' },
        effects: [{ type: 'strike', kind: 'spell', power: 500 }] },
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
        "events": "25c5343a486ccb71462813d56c8cf665543241d6d8fc6648921fd992dffd6a19",
        "mode": "protect",
        "replay": "7673fa3ec850d90d1c443e19b3970634feea682e2a5ec744ea37c322f5803326",
        "state": "8bfba22db0161ed74e88fcd9e382335b4970ae3a0a691dbd3a2d3dce1cf4ba5e",
      },
      {
        "events": "78731e4ba7b51f812d1ba001b5c33ea57a0eba33b221ad88910fc05b8e744f50",
        "mode": "miss",
        "replay": "d67490e95beaa17eab9a4e58e51a4a7baac7fb64876581bffdca774f2ca2125d",
        "state": "dc983b416d9dbd50dda1acee7d31a6ea72704fd3477f5a5749975f5442ed6b1e",
      },
      {
        "events": "aa21c2fd7db7309ded89a5c82d6fc3b7d45d4b67271d87e63e0c26a3eda8e8fd",
        "mode": "petStrike",
        "replay": "23cad560da511cd5bd7316641e4dc2340baecb11ca2c9c8e7a036b3d7ceedbb3",
        "state": "c8264ca0989531332ca6cccbf73c38825cdbc08abfe0b76ac10d652f7f2fc883",
      },
      {
        "events": "067b67e24a0b14cf67bdc303495c56c94c52a459513e478aca99ad953f453942",
        "mode": "spell",
        "replay": "d1304cee3a4bacdd68271af5d391bf539a7dac298b87cc83fb627f69c6d877ec",
        "state": "f24cdbfa5aac78c11af0a7996de5791005cd196c24d80c8aded1e1ccf73dcb68",
      },
      {
        "events": "1015ff8c7f90e85f8a403ad2192da8519339721313507d1ec0d00dc5aae1979f",
        "mode": "physical",
        "replay": "d9d5020e00856d84aa6ef0d364aaac6cc2f2151306e779c898e5df12694124e3",
        "state": "6b3aa3a6d960aec1b3565d84300ae70392b6c173411c4164961084ec2d5bd646",
      },
      {
        "events": "dfc81342c6867b856816640788cf4869d10e378f9b68451a2b965c8b61262914",
        "mode": "heal",
        "replay": "9992a40868fd4827e316aaf2268d69cfeb695909fe5b5ca3e21de2e4f8768481",
        "state": "4d73c81bb70f050e8c06d5f6e80f52d86bf8d8b3328ebd4b7d4cc41b406ee371",
      },
      {
        "events": "2feef8c8d494a81e0c141ce40cdc78c275f5a5e8fc1ebd557afa10e4e440d8ca",
        "mode": "eagle",
        "replay": "38b9fc410335857534da3fca1ff295703437d0b8cd07e0e2920a64c8dc6c28d7",
        "state": "b58a693c3bcd7ae9749c953c572de3d2f81ca3e6993464a6bc91cd8de95ffd6b",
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
        "events": "b6ae51c7470fbf31c24352da9e76d7809e7761699d8181d7f2671f7224650356",
        "name": "开场及五次主动续形",
        "replay": "0e46086e862e8649bed2bb36d779c16950d8e8a88f87a16f990076ebe84798b9",
        "state": "a6eb6de38a8caa5ec152d86ff6e9a6f6993480f4ae25c08b491066ab38cd7f42",
      },
      {
        "events": "62091814170dd2caf188263ac4b2d99b03d898fac4b6d42be7af504f3b4550c1",
        "name": "额外续形与同源刷新",
        "replay": "9439c2c9b7e9b79d1ee4e583a3626bbbc83ba8e0b2c6f405e963f8c4b052759c",
        "state": "352a6334555aeacbe98360f891119bebf33ab483639c6257b965b41505112141",
      },
      {
        "events": "8a2b441d57d80c95d18e1f4113dc7e414295ec3130073b82cab10443934c3989",
        "name": "兽形自然解除时同步卸甲",
        "replay": "d8574dadcf0808ef6f15d4a2a83835cf10837d3188c99635cd822d9dec81a844",
        "state": "aaabbb124783e6c89ce10f0ec671a008fcca05b297132a77c2dd8e4de95cdc08",
      },
      {
        "events": "a5dca73b4741f5338b93c85446ada148c9f75d7aff6d1b35e9e226636f3483e0",
        "name": "异源低量刷新及人物战意",
        "replay": "32516be4f1d77847466abc26073752176991fb8716e9687b1093f247125dc6ee",
        "state": "0d03766fd2982aaa60ba2dfa764c255fd0512015454a451cea813a509a1a949e",
      },
      {
        "events": "bdd9da8b65a4d9e68f6f776659c001e53dabbd1eee15c5e3292d84971104a8be",
        "name": "灵兽养息末跳无战意",
        "replay": "1d85865930d7f9152ce971d1706799aa0ef834921dc3547e840c97ffa8769a26",
        "state": "a483fc644fad628b85ca6128ca7e657924bb5884a2e3ad6abd76fffa14e80a85",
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
