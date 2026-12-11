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
        "events": "e2c058c37d95979edd0fab75550ea64e073d73feae650f5512ca4e86bd820590",
        "mode": "sole",
        "replay": "c7af1e4565937942eca95806cab9adf04e553ae8acb01fb220986347cfb84175",
        "state": "33d12c74d880a08eebee079fc77074514bdad2c67e1a32be45e12b5fac22554a",
      },
      {
        "events": "14921c9c579f33413c38e7f2036642054c4812a9b4edac4a8db6672370c22c95",
        "mode": "sole-team",
        "replay": "c7af1e4565937942eca95806cab9adf04e553ae8acb01fb220986347cfb84175",
        "state": "248296efe517944f17051c291861018cc837da91ea213a73d11c754e5a2fc5ad",
      },
      {
        "events": "678af67b3cdc027d98a525cc80b4b933823518d0c448d2959e3ad87f2f81eb9c",
        "mode": "furious",
        "replay": "c275b8409ca456e9e3f0e4f66a15d97a50f466a04a3381ab797cbc3fb84ee5dd",
        "state": "5492ddcd6f4dadac6df9203bd22cc6801b35157c485bb76fa6ad505b4572e7aa",
      },
      {
        "events": "dc7ad2c0d140870efefee18285521d35695fd96de7ad4769935c0f3d1e76100e",
        "mode": "furious-rest",
        "replay": "c275b8409ca456e9e3f0e4f66a15d97a50f466a04a3381ab797cbc3fb84ee5dd",
        "state": "1f94967d9d418e270cd51da7c33d4537df004ae0add936af4bc6eaf296b904be",
      },
      {
        "events": "9f4b169da5847a50e391c065e704bfb1eb5e0a527a76136d71308bcbe946c874",
        "mode": "down",
        "replay": "4c02eb32ff288eb9b36549ea1feafb756b7a90c51b0fecb98130efa08d64693f",
        "state": "db7e99b05a5708e9710cc566ec35bd400ef832b6d47802698a769b8f7ed16f61",
      },
      {
        "events": "49bfc3f81d9f555136ba7a8a485aaefa1af69c2983fb20ec37593dcb72a49517",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "d71c6898fecee0988939ae4bed77568d15a78335c94ed3e0bc766ce7f73cd73d",
      },
      {
        "events": "b8bb027c902009c4681c53a852a9812a8d9840701bbcdf3608282ac234f93b98",
        "mode": "wild",
        "replay": "9a2bec5e3d517a32b80700cc8430e6281933d014b39b089bd41244aacf7f0378",
        "state": "8caa7a5554853744d074d7f7c0297109a56ae223677611263c9ee3cbd1200bfa",
      },
      {
        "events": "5cec4ecb440a0c074f0ff1cb087041ca8c56d7214115a3e30c3fcc4951f92c86",
        "mode": "elephant",
        "replay": "720423b964fa93eff86cc3a2474d919257368c54f9118c15ea74c58aa9dc3c10",
        "state": "c812c1e38008c9926e9fc2d54b1ca8394897de522ff763bbd3a9d2826bc5e63c",
      },
      {
        "events": "5cec4ecb440a0c074f0ff1cb087041ca8c56d7214115a3e30c3fcc4951f92c86",
        "mode": "elephant-blocked",
        "replay": "720423b964fa93eff86cc3a2474d919257368c54f9118c15ea74c58aa9dc3c10",
        "state": "7236decbfd52a25825fea5db868e2197d9a4598873616a1502c0ce1d96cac7ea",
      },
      {
        "events": "ba331199cca707682d1166b4ccaf69224fed2997d0f7b0f8e27e7ad55ed9abb2",
        "mode": "chain",
        "replay": "a5add561b13c0ced138d509e8346533da8d0a38f178e87455dc3823410cad98d",
        "state": "67af1f8ceaac7cd5f961e9bc552364d49952e6be66206fcbfdfcec6be00b00c5",
      },
      {
        "events": "72c2088a345f433ca723589d0e48e48ba8110c693d6882788c70e911f6ef209e",
        "mode": "chain-plain",
        "replay": "725a3b0925eba11b1a922a9a311b5384a537342fe977b1ff1d1ccd48903d8864",
        "state": "acf61fa3da4baeba87fad46ac341155b34ed7773eeba86bc8f2c44df06afc63c",
      },
      {
        "events": "29f68522bdacb070366fe6fd47828ac700eab26f510512d3c404e8df053fc9c1",
        "mode": "hunt",
        "replay": "e227a54e1ed08b7df79d7a6510c221d8e6a56da4218e016cfbea4b548b1984e2",
        "state": "80c10faaf7b628dfd1ba03127acf47a084a2d8a134972425c51d69879144f542",
      },
      {
        "events": "cab2eaeca957b41a538648ddc141d02c15085f8a8c6207c3bd33fde529c299ff",
        "mode": "follow",
        "replay": "566528194c1595411a46857505bc974ede32f28392c1b4f8e4086ebe962695c5",
        "state": "2ef4376db6c4f6e1ee380047d7b061d84804b95afb0b0d28381d8c1eba04d4cb",
      },
      {
        "events": "92c1f7c8edfa738a89096f52830fac440644e0f1d1403d433949238cd0912dfa",
        "mode": "follow-lifesteal",
        "replay": "853a2d44f866bfd3bd7b23b226919e07a0ce308d9f3a79b096a93d8631bc1554",
        "state": "0625c95c41ee74a69704387d8f6a2725053aba80b92dbf319f780153c94baeb3",
      },
      {
        "events": "c1aa53c1effd41c37f2e78cfcc63d6cd0ab37fb061ee1c18a712221fa3599779",
        "mode": "sky",
        "replay": "a04cb4fed6189d166fa387d47a1889f545bc80de075865f93b1143cf2c469c2d",
        "state": "52ce5d5bca4054ac8d91c9f76e9201e151b0770bebda3a9d2834e1ed4d307385",
      },
      {
        "events": "14324c792bc47ea4c2acf306d5cb2e250d8506df32b2dee73b609692a0615e53",
        "mode": "greed",
        "replay": "4426f50f57156230d51e0ae889442855ee216681895f7d1030a2790f362a41ee",
        "state": "21daddbacf4b175ed9da432a7b40d37ed27df6a6b1ce42acb80abfb70d6c767c",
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
        "events": "4c8e7526bd36cde189af31d8ab8d8498eeb5d712b13ce7f9bc6bab9ad2bd637a",
        "mode": "protect",
        "replay": "7673fa3ec850d90d1c443e19b3970634feea682e2a5ec744ea37c322f5803326",
        "state": "5a39ee75d6a4bee7dc97a2f8cd7e536eaf9903a73f87e2877a10014c6bf18718",
      },
      {
        "events": "1b4ac2317ddb83915a4703c47f319e4946d519204da261f4fb8aecfcfb27463b",
        "mode": "miss",
        "replay": "d67490e95beaa17eab9a4e58e51a4a7baac7fb64876581bffdca774f2ca2125d",
        "state": "f393573d7bccda0428321c08fa7e2b13f39a2b91ddc91dbfd8345c853c243840",
      },
      {
        "events": "3ea8a2a1f3db5d2c6e4ecf23db6c8c1d7e17c020a53517f0d5ed3d42b2385f24",
        "mode": "petStrike",
        "replay": "23cad560da511cd5bd7316641e4dc2340baecb11ca2c9c8e7a036b3d7ceedbb3",
        "state": "9ab39574ec4874b1a9fbebe5ae731161dde433f43f3d1690e7ab3738f918c68e",
      },
      {
        "events": "dea10f9a6dfcae36d25012a7ae4f617fda7471b2c621366863e3e4057271c455",
        "mode": "spell",
        "replay": "d1304cee3a4bacdd68271af5d391bf539a7dac298b87cc83fb627f69c6d877ec",
        "state": "1a8419a89ce624026732efa1ebde045520d0f0138088c4e0ceb21986d253860f",
      },
      {
        "events": "ee2b2bc1a91aaec47060b9ee6412d2202e8f13c71efa17239a66fa8d07dd5473",
        "mode": "physical",
        "replay": "d9d5020e00856d84aa6ef0d364aaac6cc2f2151306e779c898e5df12694124e3",
        "state": "3edd05d43a92a705c93e589dc3f5ade523c728a2b5f4cda58a57cf4be9a51bcc",
      },
      {
        "events": "628782fc57adb785acb022beeb2b7d5aa41620499af2f2be9719be92c6c85c11",
        "mode": "heal",
        "replay": "9992a40868fd4827e316aaf2268d69cfeb695909fe5b5ca3e21de2e4f8768481",
        "state": "c7990bcfdc27fdbd0e7d9c91ac15cfeb7d341550bcaf6b56b95775db46d65dd6",
      },
      {
        "events": "a7344e52390e8105b484ea1c2a477d97543601acba8f18d835c1fa90d45c9f3b",
        "mode": "eagle",
        "replay": "38b9fc410335857534da3fca1ff295703437d0b8cd07e0e2920a64c8dc6c28d7",
        "state": "b367f38203009484482bf20a78aaaa20d5767a428b7ca7332ea515334ad2853f",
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
        "events": "5f0aa01f7adedb2c173c3d376f45674a06805623d3ad267c598f95f636b35346",
        "name": "开场及五次主动续形",
        "replay": "0e46086e862e8649bed2bb36d779c16950d8e8a88f87a16f990076ebe84798b9",
        "state": "21c118a701b9ac36ef23063cee2a7d2e3cf770b7e6e6bb00cb7f8f19d2229150",
      },
      {
        "events": "468c7bccbc41a6c3646119abd647bef97dead7aa54546c10267caf24ca7e227f",
        "name": "额外续形与同源刷新",
        "replay": "9439c2c9b7e9b79d1ee4e583a3626bbbc83ba8e0b2c6f405e963f8c4b052759c",
        "state": "aaad0b78f45c8db172d67457aeef8b3cd183ac7ec1ab3da5d055402811328552",
      },
      {
        "events": "2f46dcf6ee033de083ff574162c385eb383507fdda6ce8aca02c66f7ddfc2577",
        "name": "兽形自然解除时同步卸甲",
        "replay": "d8574dadcf0808ef6f15d4a2a83835cf10837d3188c99635cd822d9dec81a844",
        "state": "18757a7598d0057066f93d1c1566858d712370c6696a065551a8ca342e1c7540",
      },
      {
        "events": "0286ac97f524eec62cbf3e8f15c701e5854e89f5224e7368a808f965afcf076e",
        "name": "异源低量刷新及人物战意",
        "replay": "32516be4f1d77847466abc26073752176991fb8716e9687b1093f247125dc6ee",
        "state": "e0b9126eee6399bb6edc7f008e2a1fce57228dc4174d686b58758e007a111d3d",
      },
      {
        "events": "5667d1c151fdda909ea576fa1c82035049dd57d907b0371d192cc7fdb25b444b",
        "name": "灵兽养息末跳无战意",
        "replay": "1d85865930d7f9152ce971d1706799aa0ef834921dc3547e840c97ffa8769a26",
        "state": "79a3261d0ed4ffea14f28cecdf34891f6d31cda409ed43af801f98b3f6fc2d33",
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
