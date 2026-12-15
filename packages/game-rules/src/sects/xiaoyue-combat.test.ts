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
        "events": "460876e838787be19ea85faf208b0bee29c5f3792fc9ff75ca554437110885a9",
        "mode": "furious",
        "replay": "3767cdd113c8000582f2b5531e1f7203ce084bfa47f4a8fb15a044792e4b7502",
        "state": "8570e0559414afd05a14ac2581b5e1f9473dcc6052703329fa3ccb4e20554233",
      },
      {
        "events": "dae0b6e8e987d78da0f73112f6614b1c680e6e10bfa0be173a61d2bd78ecb730",
        "mode": "furious-rest",
        "replay": "3767cdd113c8000582f2b5531e1f7203ce084bfa47f4a8fb15a044792e4b7502",
        "state": "ee4cf4c382ed08f14a350a112ce44d23ac23ba2d58dcb0aadcda4f6eb5898f65",
      },
      {
        "events": "3e65d58ad3357f46c4f8d6163812d3f71226c6c613638b207cecdd8c019db291",
        "mode": "down",
        "replay": "47de881d638f7e769a13480c0191d8ae502572fb3fdff479bf445153b38f532a",
        "state": "06374dc77ef353a3587e50e6cd6fd08f0bc1ff5dad6139a040e888e33c99aaec",
      },
      {
        "events": "78431580efd28fa0b4e98175da766fe77124eee1d57dbb0351c65aeb11d61912",
        "mode": "down-plain",
        "replay": "2795d34c9927ab43c4a2c22342be50fee09c7a51021a2561d37fd124a33d9efa",
        "state": "f4c8bf6427b885b511a5e539776bd421f7dff8559da6bb64166594c7432f617b",
      },
      {
        "events": "6176c3a0a323b995cfe21c2aea180627ac466bcb39cacde14e0566f3c5f9dcd0",
        "mode": "wild",
        "replay": "2142390d4d846093ea11d1c94d96b69ee21caf5221157363248a919b472bdc06",
        "state": "dcba54ca20736b4a67bbc08a37df70d832885b38a171712437ee4bb20cec7717",
      },
      {
        "events": "c5c2c742f1cd7fb8b5de57527e70b2df8c01653ff5084705b0990e06900f9bb8",
        "mode": "elephant",
        "replay": "467ad8bf6ece5dbd7a5e9a2f86bf178d6902d73268b299f5d02f493a8e23ef29",
        "state": "7c5ecdc1068592065a56af4904350d16456ddf4cc84a16b141d6a5a6c040fd78",
      },
      {
        "events": "c5c2c742f1cd7fb8b5de57527e70b2df8c01653ff5084705b0990e06900f9bb8",
        "mode": "elephant-blocked",
        "replay": "467ad8bf6ece5dbd7a5e9a2f86bf178d6902d73268b299f5d02f493a8e23ef29",
        "state": "b683c1402938a2d4f1b4ddfcde9b50c5b501afcd4ae4be273093142fb38d4b9f",
      },
      {
        "events": "3f84a739dde0f920f363a093e35ea0175c7cc8ef4ff30e9c988c9ff2b2a24194",
        "mode": "chain",
        "replay": "6088cdbe53805c5338b87c237aa45a9230cb8e4a4ce5e0d0a7b7d0b1e715ec2e",
        "state": "5a58d507a1cc81f565076a958d2abf4428af5a883f99398c6ea4d4ef09bcb473",
      },
      {
        "events": "c055534043a91c3c962e8038bb9c76294ce7092f9293f8fe2510ccb79b52cb6c",
        "mode": "chain-plain",
        "replay": "6217592df11e685a44d9a1f909b6a29c7cfca9fed25590573608be2f2ff0b990",
        "state": "4a33d64ddab7aaebef4a7bb79c74e6e68f99ed80c5f16504cab42a36992b0a59",
      },
      {
        "events": "3e0c149ce583ef35718ac274167f434fe7cd660511c65b36514f0bc857c2aad9",
        "mode": "hunt",
        "replay": "590314d47badeb7a2af0a224a16b283ed2e870453404261f67ab14fad12dec11",
        "state": "7b74444da0e112d51659135dee90066bfcfbe0efb042bd056598923aa2c7ae6d",
      },
      {
        "events": "6a34b66d511b0bffd410bdc6e2dd3822ba4f98cd8de5f0a1d7634e8ea9e5e2cd",
        "mode": "follow",
        "replay": "3f7bce15278bbc7bed87c422a7e2c867fa74337d3f46715d5a6b64f7b3627ca0",
        "state": "5ab6ecadacf5981d8ad72f3a99a95464483c01f582743424ce0bcde6c208aebe",
      },
      {
        "events": "276e433f96ce701583ed69cf802faeb5cb7976fd7c44d9be8c2319a9e087404c",
        "mode": "follow-lifesteal",
        "replay": "f33dca8c34663a6e43afa3478f94ea23c67f7e215f1f031a27317aad79c66c39",
        "state": "d3e6573962456c9917d8ac90168888bc322ac20e37b10daa15c3a0d834d2bf47",
      },
      {
        "events": "6eab5de466f8720893265a6a45568a6bf31e6979f17018cbf4762312a595e2cf",
        "mode": "sky",
        "replay": "cac25662958edeabbcd343574169ef76ed4825c3d56dcee1e84f50dbdcdd6c87",
        "state": "275d3edad0d2d6141070084915e3964efc21b3b5f9bb8a9fd4202e7745928ea4",
      },
      {
        "events": "d1e9cfe1fb0c089eb5b2c28bf6afe640b7b874e09330f029709fb83ae113333c",
        "mode": "greed",
        "replay": "a8f841fe884ba187dbfcba5bc99cdc1bdb404cb9d442b65bcc558bd9f0871eb2",
        "state": "dd1f7d98e02c529444dbe19c55e057e0069141d62a8fbafed09ae0790742ef57",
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
        "events": "6604d60a11bc6ac7ff3e06f2350c605fad32c5c2812fa0e15b767943ae0d1175",
        "mode": "protect",
        "replay": "a893286bf39b6e58abaaad4e18120f745c8553f5b913e4dd93978dc459ce3949",
        "state": "24a809c66fa25bcd5e5a232a01dba9e59fd093c32a1e6af32381bcb7f76088eb",
      },
      {
        "events": "2c092534d3b7bef4e0e085c065b804a90782e0736a1366911ffc02d790a4c760",
        "mode": "miss",
        "replay": "57d98f68b1ef795e8c8a61b14f1fe07bd0c0393c69b013209dab81ec438b9ce1",
        "state": "f0615a4dffff134220296906dfaa2fb110e55d6032edd66f1d2020e2d5d933ad",
      },
      {
        "events": "8c035dd2289a6c3e7a32fdb83d9812425ee0ba0a078bc537c6b4810ac9c639a4",
        "mode": "petStrike",
        "replay": "13a11e92ebd94ea871b4232080f9f49c537c48497d5012946e477742500b1328",
        "state": "b189f56ef312dc2d9a005c6227625bcbcc76dbe8862a12c37cc236969434d01f",
      },
      {
        "events": "9d61714227b74dd2580846815be5ecff880f4c8ad62b4dc00124859c71e9cfd6",
        "mode": "spell",
        "replay": "480d9c19e86314188446a86317819bcc91ba3b3d2c53329142a3d5ff01a14241",
        "state": "bf534a44990bb269535fbc1409b653a919320ee015098cf905f840250988bb15",
      },
      {
        "events": "eb4925b67c89c3c62358b4f571448d2d17f6c06bf52ad0180aedbaa8be098046",
        "mode": "physical",
        "replay": "b78d69eaf96d3cb1962470977e52e3456db9cbd39bb2e32e39e5338742faf7d5",
        "state": "ce5eccf719ded10fcc5fdf40da23beebcca070b7bfa6db8c0b7c78f8b25739cf",
      },
      {
        "events": "e95138d668dbd32f4a9c4196d0314120ea67f772cd14c6f7ef6f7e80d4ca6524",
        "mode": "heal",
        "replay": "d34cb4ff10abfc80349d75ed21ea0575d197be282d51d5fa54805602147030cb",
        "state": "877510dd3c422d3f3c7d5e71472e464852ee6f00c5e21b53662df514e54a4f74",
      },
      {
        "events": "4de34331d1ca320c5b5372ade68d190ef2a9c3d63d3b016a028c4e051d6552c8",
        "mode": "eagle",
        "replay": "5f3dcf2e0841082acbda7ae9d3b83a69edff12a38d7516e82fc8a3adfa77e2ce",
        "state": "9971e5e8ad082f4840fea2da705934acd95d1869244723a8eb007ad5119b0f10",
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
        "events": "c16945c5489f0d94981d71a76d050031f3b799c46b7ac5c59297d89bbd723a9b",
        "name": "额外续形与同源刷新",
        "replay": "ca70355d8b037076ac767a9d1d1fa75a351097a799524414d70dc234dbc7c239",
        "state": "ecd96c39b788c1cd4fc8548a8f585945d1ff6e39de9908a1f4ce761dfc57a1f0",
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
  const damage = (def: number) => Math.floor((1000 - def) * 1.3 + level + 20);
  expect(hits).toEqual([damage(firstDef), ...Array(count - 1).fill(damage(skill === SKILL.RageEagle ? 100 : 95))]);
});

it.each([59, 60])('心法 %i 级的连环击逐段衰减，附伤只取心法等级', level => {
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate >= 1);
  const { battle } = xiaoyueBattle({ level });
  playRound(battle, cast(SKILL.ChainStrike), { t0: { type: 'attack', target: 's' } });
  const hits = battle.log().flatMap(e => e.type === 'damage' && e.sourceId === 's' ? [e.amount] : []);
  const factors = [1, 0.82, 0.67, 0.55, 0.45, 0.37].slice(0, level < 60 ? 5 : 6);
  expect(hits).toEqual(factors.map(k => Math.floor(((1000 - 95) * 1.3 + level) * k)));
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
