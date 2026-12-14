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
        "events": "97321f6b2950668b0626a369274eee6b055b52662a2279a7bdcd9273c4a9b7a3",
        "mode": "sole",
        "replay": "d023377816549c7263ac06d80c3a4545a0a496d5baf03f9b7ba13353b9dc035b",
        "state": "848987beb8be52482b4312d9a0c62b169a00fecf3278c9b4a747b998bc3c4a30",
      },
      {
        "events": "8399658248a063e58b0458d028e7e5935fbced211679aafd706721d581c51161",
        "mode": "sole-team",
        "replay": "d023377816549c7263ac06d80c3a4545a0a496d5baf03f9b7ba13353b9dc035b",
        "state": "4f4ee9c8e90d6ab89c9a1d3a9b282ae967bf50d81102b02475b9f7791365a6b5",
      },
      {
        "events": "5627e5693fd3d6e79d88f2ab20b4daefc10c344b881ced104ef39f4ae3a9be9d",
        "mode": "furious",
        "replay": "0ce7154d5ad3ae41943d2c94848551030bb803d53b103de06ea4d3157a31681b",
        "state": "1309c278d54f0bcca3af54de9383594efc49059ab8298b9ad4e749b1cd317191",
      },
      {
        "events": "1df30c8d6f6650d83332373e1fcba68ad3069c7b4f9ba9bf42891c01bf30c123",
        "mode": "furious-rest",
        "replay": "0ce7154d5ad3ae41943d2c94848551030bb803d53b103de06ea4d3157a31681b",
        "state": "96646e9adf05f47bfaf00d9ee4cb764eb4583d763019f606f59d48cce6ae34a6",
      },
      {
        "events": "58d2634dcc453ee71f0179270f8cec82b9b5ff2e70b37ffe8457e40dba366792",
        "mode": "down",
        "replay": "47de881d638f7e769a13480c0191d8ae502572fb3fdff479bf445153b38f532a",
        "state": "a366f745e33e6894f5ba904dbf304790bc4ad9ddc1381c17d0d579bd97a78e41",
      },
      {
        "events": "d30355f44d03a25860afdd4679baece90569333aeb3afd85df886d5fd370504a",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "66874638db1616b26c161b576e7f898020b1c59980ebb785eb3f3ec4ff5be454",
      },
      {
        "events": "54563c086d58017b19c708f326e28c15e223cd43b152ce86f3ff7726fb41bc36",
        "mode": "wild",
        "replay": "2142390d4d846093ea11d1c94d96b69ee21caf5221157363248a919b472bdc06",
        "state": "cbfb414c6b1e9d12ff10e1f75d2f8c318cac41fe0afc8b516ba32bcdb14e6495",
      },
      {
        "events": "c5b1e0433ec0de3b1853301fc1b3f3f2ea2b4ba1e5256f666706000bb8cbce67",
        "mode": "elephant",
        "replay": "bcab2b6ce1005512b6e86e957c4f128f37dc027d19739b5e8fca774857661fc0",
        "state": "4e2e70805be3527c376e2056cab20c8541cebd253f9ec2855b0c8637125647ad",
      },
      {
        "events": "c5b1e0433ec0de3b1853301fc1b3f3f2ea2b4ba1e5256f666706000bb8cbce67",
        "mode": "elephant-blocked",
        "replay": "bcab2b6ce1005512b6e86e957c4f128f37dc027d19739b5e8fca774857661fc0",
        "state": "5f0662ceb27e6bc0d6bbecef3c6957b667f93de20c6986e6204ffec9ebb43ed6",
      },
      {
        "events": "3a1f8e24ad4de33b522265f91b4355fd3e455ebeed12263e8f846ac04908bfe6",
        "mode": "chain",
        "replay": "efb2120800562222f2a815b420b81186cab7fa9da340e4fcd4ac8dd207c59e75",
        "state": "7488f38c6bf86e998646153ba7b41e789a280fac21f95f55f2b4d65da7508c22",
      },
      {
        "events": "a761a9a83ccfe2909339da9c036096685aefb440fa79f2162c94e358c693dcf8",
        "mode": "chain-plain",
        "replay": "05a576fbb7560a041969560c04608a8edfbc6dcd05689a03c376043b7fab28e0",
        "state": "aa08729951b95d86fff3b6462ea2a26c210a4d57ad448356f31ceb0b52442136",
      },
      {
        "events": "03b8a50efe5b7797805f22530d391d5ebd667e4822c4f51a0c9f4935cdd7d353",
        "mode": "hunt",
        "replay": "590314d47badeb7a2af0a224a16b283ed2e870453404261f67ab14fad12dec11",
        "state": "d6a3f17d9eba9959762bed0ac22f2dc38f59357e13477c72a0f07a458f617494",
      },
      {
        "events": "090ff92deb8efc1e2ae74d67b3b20a691ebb99b8c49ae83afe81ab95634355e0",
        "mode": "follow",
        "replay": "9a914133d94183eac4899aef296c3da6886e15df4b638e35692aceda2a00bf70",
        "state": "c0e4c86e2b7c3ebccfae73e2f1a086c355c0465953af4df3f668ee1593400c68",
      },
      {
        "events": "d515b6e3ed746a74365a2e191646c7ea3739a26437c5d469617ce555d1f9bd32",
        "mode": "follow-lifesteal",
        "replay": "646cd91de9d59fb1dd7412b806b19ddbf17dea7143ca3ee6e48b94d767e92eec",
        "state": "f94449f4abbc3718921e97ddab15eafc0cf8a573376d757ad483f526b92bb3d1",
      },
      {
        "events": "550efe8596727b3023cf737325bd6c61f70f688bea25b762baf021d4a8482c4b",
        "mode": "sky",
        "replay": "06b7faffefeee999fc117cedfc2918594a22557539839b6972cf0d4034ac3df2",
        "state": "fefa8fe3321cdc501d330a0401f421e6d4e9f3e4765aedbe9225d0a189d08628",
      },
      {
        "events": "46a4bc6a2f8d714e823c419f1f6c114efee5a8d95de073b0ae7cece5a1597e6f",
        "mode": "greed",
        "replay": "1834df53c8cf96022dd6613d6b5cc9d0cfccf3c97bb5e0e13dea1a505324772b",
        "state": "d7ffe31df6a6a51c6c30f5e42b83ad43d0986c61d6c4492d4bcc5efe2a0501b5",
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
        "events": "6131835f2778405cac3e58c5fe546cc66a1f1cee1f0d45c3aa4b0585962003ac",
        "mode": "protect",
        "replay": "a893286bf39b6e58abaaad4e18120f745c8553f5b913e4dd93978dc459ce3949",
        "state": "8cd77ee0dc4936533a8a4e8c8b71989cdc5c35aa903c11fd03f40ddd26582de8",
      },
      {
        "events": "03090f7243afc85aba97ed0ae272ccdc97644897ed95638d8783e10d4ba1683d",
        "mode": "miss",
        "replay": "57d98f68b1ef795e8c8a61b14f1fe07bd0c0393c69b013209dab81ec438b9ce1",
        "state": "e449dfbd6c30d87ac9b05317a40accb8b20e4926f141d175dd6c9838e94220bf",
      },
      {
        "events": "df09059f9e4e38fe4f841f5baa4ca6c9f51495981f8e5f816f224af9e78ce1a7",
        "mode": "petStrike",
        "replay": "13a11e92ebd94ea871b4232080f9f49c537c48497d5012946e477742500b1328",
        "state": "c83c30bf9ee89c45b2fc9f5bcccccf0684ea17eee05795c0a241a89be4a45727",
      },
      {
        "events": "5f8cd1670dcd8248843b022c8474abc70dcbd0fe1f3673186557415a81707e1f",
        "mode": "spell",
        "replay": "480d9c19e86314188446a86317819bcc91ba3b3d2c53329142a3d5ff01a14241",
        "state": "8e60991ba541c4e48b17a5d74de20cd40342e8e51e8de3fe840d7b87443c690e",
      },
      {
        "events": "2811670d35b806386c5d7af4ed2762b372f4806dfce1430ed83ca42ac3d1ef0e",
        "mode": "physical",
        "replay": "b78d69eaf96d3cb1962470977e52e3456db9cbd39bb2e32e39e5338742faf7d5",
        "state": "b197fed78383dccb82fb1a2be57e732c6f9145d1d4e7cee328c52124c6a3213a",
      },
      {
        "events": "cfbd6c115b87c34328b2bb102642a36eee67b68fc58968b51b538d6699ec3381",
        "mode": "heal",
        "replay": "d34cb4ff10abfc80349d75ed21ea0575d197be282d51d5fa54805602147030cb",
        "state": "f80d42601e4c9abedee1593bce51f5771640e7113ff7a53f666cfc6ad7a653a0",
      },
      {
        "events": "af16287ad2e9cbefdb2febeb346e9aad21e25ced99f3cf23dcacde37b197b349",
        "mode": "eagle",
        "replay": "4a9e649e98ef163f8336a2ff98e3e01052a2535ac54607acfdbc7e89630b93ef",
        "state": "4f8c960fa6326a709a738bccec357e4c533215d924e05641f4a1e62c9dcbf47a",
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
        "events": "2fc063a44c9dd99226ec25c73f2abe1ae21d57f3af2d61aa955f6c4e22afb55a",
        "name": "开场及五次主动续形",
        "replay": "4278984aed93d5da78fe9162e0265f921f0373575d82966ab0e81ce079aee98e",
        "state": "b59f0a1f386e9a58dfcebfcab46eda802eeb4e11835138d67ec83cd6026df3e1",
      },
      {
        "events": "6a70691627c2d76ab963c04a1f4dd0ee8abb1e7898a4cec3a84f36a8d978c06e",
        "name": "额外续形与同源刷新",
        "replay": "f44d8a5bb61a2de47e68ef8fd0486ee1c757c6b59077deb8f5517a4929bf9fcd",
        "state": "308cb7f76202d83927b62ff32de8348868368a741bc9edaac02f809026081f61",
      },
      {
        "events": "4b9043303998dedaa418b78750d13d5eeab3b73547d2d0f8f73b424c8893031e",
        "name": "兽形自然解除时同步卸甲",
        "replay": "f647b878c2f8dbe7bdfe320091753e315f6fd5460b12b998cb211f3542c6aeda",
        "state": "cd4f9d9af28a6b261b94ffb70b5e6336a970567d38d9895c44f84b65b6f87b2c",
      },
      {
        "events": "fbe73fa12a97f90deefb501c1f4d88746ca762247065b28a610dce8d5bbc82c9",
        "name": "异源低量刷新及人物战意",
        "replay": "999c689f18b592d27741636dd13f9d67c1183af6497f369d24ce014d219d52b8",
        "state": "fb70534659fbf03ea9e8b5dccbe93d8f29c51db088818522ab8de175a8b8938e",
      },
      {
        "events": "c50288a2a66f9ff5f8a3fb9eb049d708c3e637b67c61d064fdd303dc2add24d2",
        "name": "灵兽养息末跳无战意",
        "replay": "b9d6426ccdfa81a84094eb4dd93211623531a058da5d144a9d7bf2986683b5e9",
        "state": "a7b6852858d44229615fdfb540521468e9900f333409ea448c92fe25bb9ed093",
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
