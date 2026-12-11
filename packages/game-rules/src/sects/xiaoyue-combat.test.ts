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
        "events": "46556d3b04a541d2e1bc92763a326e8ca7fca6a0f10d1d444b859c30104ae4e7",
        "mode": "sole",
        "replay": "c7af1e4565937942eca95806cab9adf04e553ae8acb01fb220986347cfb84175",
        "state": "95293dffc461c9f2154c2d7952d0935fd24ca0bfbb2b42843430b141acc3798b",
      },
      {
        "events": "04b215284dba6025ed1d96a03b22c1e023e5021e21bc0b486d8644785fb24a62",
        "mode": "sole-team",
        "replay": "c7af1e4565937942eca95806cab9adf04e553ae8acb01fb220986347cfb84175",
        "state": "7a255d047bf1fa50bfbd1fd727626b3cb4425aa9ece3fd3a90bc7fb20df054c7",
      },
      {
        "events": "6f381429cdecc07bed2df62c301370359d2a1aff07c0131e58f380a5382ea412",
        "mode": "furious",
        "replay": "c275b8409ca456e9e3f0e4f66a15d97a50f466a04a3381ab797cbc3fb84ee5dd",
        "state": "4a2b5b7668d653e21f467822ef78022bf287f845eed354e08dd6700b10d78dad",
      },
      {
        "events": "070a11364dc9dfcb001f9c59adc3d3a1530963b3514a24d7b4960652a0c7f599",
        "mode": "furious-rest",
        "replay": "c275b8409ca456e9e3f0e4f66a15d97a50f466a04a3381ab797cbc3fb84ee5dd",
        "state": "7b721a6373ef93ed522876af69b7a308fac6913bbf970c5e10f839531df9ad95",
      },
      {
        "events": "278debb0f1fd360f79cff034a879d58cd889e546c804132eefe9a743b9a47625",
        "mode": "down",
        "replay": "4c02eb32ff288eb9b36549ea1feafb756b7a90c51b0fecb98130efa08d64693f",
        "state": "56da210241bd855bea5dc7461e177ae8e1e45877a4e37f707a1b01bc7863850d",
      },
      {
        "events": "f33f21fd8cb90c0cc22ce01a135e5e6410eecd1b7dbc68ee589eb892d645d25c",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "6a3c43d53d9928eacb95df2f11eaa75f47ccf4d5e59081049dc68ef7ee909197",
      },
      {
        "events": "3b3ff771c304cc6f6c7ac4011b0163a7595b981d7fa2469d0347045e6c740ef0",
        "mode": "wild",
        "replay": "9a2bec5e3d517a32b80700cc8430e6281933d014b39b089bd41244aacf7f0378",
        "state": "d1b1a9ddb3996edbf19638ae8cb26cdb9bd3983edca5dec904784d76bf3a5ac0",
      },
      {
        "events": "93a549ca72a3083d02683630622e22a43725bc8bfb523f325c598dbea3450abc",
        "mode": "elephant",
        "replay": "720423b964fa93eff86cc3a2474d919257368c54f9118c15ea74c58aa9dc3c10",
        "state": "e5af61a782aed10a09f66bc36bb97a0f08cef62f6f62c7087477a6637974856d",
      },
      {
        "events": "93a549ca72a3083d02683630622e22a43725bc8bfb523f325c598dbea3450abc",
        "mode": "elephant-blocked",
        "replay": "720423b964fa93eff86cc3a2474d919257368c54f9118c15ea74c58aa9dc3c10",
        "state": "d6b2874e11b30c417094188f0fbece0a3b5af8ce47bdc54c01c1174121a28ba3",
      },
      {
        "events": "4403fc0adb1dbf6e670722cccedc0c34a7aa77db2fb1e7290e9cbda060abd5b4",
        "mode": "chain",
        "replay": "a5add561b13c0ced138d509e8346533da8d0a38f178e87455dc3823410cad98d",
        "state": "ec179c7cfe080075262f81ca2b3c4849376e2249db04a3821591ed5134dc947f",
      },
      {
        "events": "be9fa70b206daad1ca3bbfea25e39f4c6b27e334f3133779510e7fca5e8999c5",
        "mode": "chain-plain",
        "replay": "725a3b0925eba11b1a922a9a311b5384a537342fe977b1ff1d1ccd48903d8864",
        "state": "fa3699d05cdfd96cb3bd59efa8b90d21b09bd8a4cf3f46630282a48bd83ba6ea",
      },
      {
        "events": "64290debf930e3a2f6572146fb85c555fed4852c975b1613799eafa8919a5867",
        "mode": "hunt",
        "replay": "e227a54e1ed08b7df79d7a6510c221d8e6a56da4218e016cfbea4b548b1984e2",
        "state": "105cf4c7e79d9456c09b429e6ac116802dbd80f0d9dc58c443598b3db4d7ce4c",
      },
      {
        "events": "3b40ea57b8042edd697e8d7568f7dcdefa529d934bc94bc03dc71dec0c9e36fa",
        "mode": "follow",
        "replay": "566528194c1595411a46857505bc974ede32f28392c1b4f8e4086ebe962695c5",
        "state": "2fba3de67715ed79ba9ae4fd7cbde9244e0a1aaaa20011a8d283fb905cefcba9",
      },
      {
        "events": "b78c671a5329ae4e81fa57b6c3c388fa5a7b05b3f03d4a886b8dfd4cb02016a0",
        "mode": "follow-lifesteal",
        "replay": "853a2d44f866bfd3bd7b23b226919e07a0ce308d9f3a79b096a93d8631bc1554",
        "state": "7f00efb188ae3774c5a0ce9963ea98e79db8aea45ba4a6bc63ec56f646772aaa",
      },
      {
        "events": "0c27d3dfea9e302393bb7c8fc170d6826613e04f26e3500d7931d1b6071e0240",
        "mode": "sky",
        "replay": "a04cb4fed6189d166fa387d47a1889f545bc80de075865f93b1143cf2c469c2d",
        "state": "7c88277e2ff4b8d9383efc61ad7480af36a8981f4d644a70757a712a236a270a",
      },
      {
        "events": "785d0b5c21c4696b4208e2a72cd17db19a639710daa7936fd948d40833fa8ae2",
        "mode": "greed",
        "replay": "4426f50f57156230d51e0ae889442855ee216681895f7d1030a2790f362a41ee",
        "state": "05313dbba392b5e2f389a19bfc01ef2248d11dbc7eb4c0103e0b8e3367f0cd55",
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
        "events": "c9f4600f8eb7190c745704965d931930338406bc986563d53d8aa604f7f00c5e",
        "mode": "protect",
        "replay": "7673fa3ec850d90d1c443e19b3970634feea682e2a5ec744ea37c322f5803326",
        "state": "29cc70b99c2e951164d888cff4bc908aec500fbba1fc7c724be8a3f9dfa6a8ad",
      },
      {
        "events": "81d90821306c8e6b1a699d37b7981157d1e3bf13523867c5fef96749970c8c98",
        "mode": "miss",
        "replay": "d67490e95beaa17eab9a4e58e51a4a7baac7fb64876581bffdca774f2ca2125d",
        "state": "6b55a9d5928875acc7f967a674f36154096b192cce5b639540d43b13f0926cf8",
      },
      {
        "events": "8fbdc4f2e12b9f250550cbcf045fa7f243bb76c587980f4f42c98071b6481169",
        "mode": "petStrike",
        "replay": "23cad560da511cd5bd7316641e4dc2340baecb11ca2c9c8e7a036b3d7ceedbb3",
        "state": "607fe7a06f34f0b8b67109e698a55cdf14b006e40b56c86378a7875a426a83e1",
      },
      {
        "events": "4272776c31db7fc5457f0c176f4ea44e2f3d9f0ec159813f661fc90282a90baa",
        "mode": "spell",
        "replay": "d1304cee3a4bacdd68271af5d391bf539a7dac298b87cc83fb627f69c6d877ec",
        "state": "145a4177b36699952928f1bcafcc59b33fe04ed8c95e0e3407ca25b5fe0120dc",
      },
      {
        "events": "1e8643750fbedd823310818ede5de8a3d1331444797a2a8a90509f28b6a96dec",
        "mode": "physical",
        "replay": "d9d5020e00856d84aa6ef0d364aaac6cc2f2151306e779c898e5df12694124e3",
        "state": "689b3f89555e4d258e976b211cafa32d86d3e9c8f1f18caf1b831d0e437224bd",
      },
      {
        "events": "370d2f5216dd416647c57c403a4718dd22cee9e62fa35ead8b5fb99ec87f5d53",
        "mode": "heal",
        "replay": "9992a40868fd4827e316aaf2268d69cfeb695909fe5b5ca3e21de2e4f8768481",
        "state": "c7ae2b4733b4e88936586ed5a7a6269706af90a3e937674c6ae1a7400c0f125e",
      },
      {
        "events": "878f5c7385c931ef1a62a1252a94d303e8694a3da6955cbbe8e9fef882773df0",
        "mode": "eagle",
        "replay": "38b9fc410335857534da3fca1ff295703437d0b8cd07e0e2920a64c8dc6c28d7",
        "state": "d1ddcf0f1b2a033427e2b64d69231c604055b8b8c8626f08e2123b66294bdad8",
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
        "events": "0d5c4e1eb693879f38c1d2f51cd3fab05ecb2548b68b9371bb67071997151bb3",
        "name": "开场及五次主动续形",
        "replay": "0e46086e862e8649bed2bb36d779c16950d8e8a88f87a16f990076ebe84798b9",
        "state": "b965720dc14cab3a70657f4ae3cb66c50a0b7aef08bdc51c1e0fcea6dda6b6dd",
      },
      {
        "events": "fc73746a294ede560f05bdce58d9a1bc6e5d94cc53531694414e07751398af68",
        "name": "额外续形与同源刷新",
        "replay": "9439c2c9b7e9b79d1ee4e583a3626bbbc83ba8e0b2c6f405e963f8c4b052759c",
        "state": "b09ee597d481f79063779869dd187aac90a8aaaf5b4cf96d2a215d18d8e3eb38",
      },
      {
        "events": "83c2287c3ef54d35537d6fe102b96938c83cacd99e1116673dfa512b3ef2a06c",
        "name": "兽形自然解除时同步卸甲",
        "replay": "d8574dadcf0808ef6f15d4a2a83835cf10837d3188c99635cd822d9dec81a844",
        "state": "89ed8bee5cc43e7e8b447b8eda49304ad9a914feda130fa84c8e3babc1746121",
      },
      {
        "events": "32e783cb1e28298e5593a25ab8fa536b417b49b6712e49700c63d580807f7011",
        "name": "异源低量刷新及人物战意",
        "replay": "32516be4f1d77847466abc26073752176991fb8716e9687b1093f247125dc6ee",
        "state": "e0d4b644d02d34dd7f8e65de91bd49ec234c8a5fc5e5e136742616f7c7e2919d",
      },
      {
        "events": "0789d9acd2500d7c9b51e2547db13bc85857697e4d33097226607efcffaaa1ed",
        "name": "灵兽养息末跳无战意",
        "replay": "1d85865930d7f9152ce971d1706799aa0ef834921dc3547e840c97ffa8769a26",
        "state": "5e77b70405e37be800ed546137e61603661220f7c2e575c2b7e6f133eb8b1cd7",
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
