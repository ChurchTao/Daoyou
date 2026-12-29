import { REALM_ORDER, type RealmType } from '@daoyou/constants/realms';
import { BODY_CULTIVATION_PACK } from '@daoyou/game-content/body-cultivation';
import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import {
  DAO_EQUIPMENT_TEMPLATES_V1,
  DAO_FORMATION_INSCRIPTIONS_V1,
} from '@daoyou/game-content/equipment/base';
import type { CombatV6EncounterTraceV1 } from '@daoyou/game-domain/combat';
import { DAO_EQUIPMENT_GENERATOR_VERSION } from '@daoyou/game-domain/equipment';
import { recommendAssistants } from '../../assistant-recommend.js';
import { assistantAccess, weeklyAssistants } from '../../assistants.js';
import { getBodyCultivationLevelCapByCultivationRealm } from '../../body-cultivation/config.js';
import { generateDaoEquipmentV1 } from '../../equipment/generator.js';
import { daoFormationMaxLevel } from '../../equipment/inscriptions.js';
import {
  getRealmStageNaturalAttributeValue,
  getRealmStageUnallocatedAttributeBudget,
} from '../../progression/attributes.js';
import { towerReferenceBuild } from '../../tower/reference-fixtures.js';
import { automaticCommands } from '../auto.js';
import type { CombatV6PveHostSession } from '../encounter/host.js';

const builds = {
  lingxiao: [16, 60, 0, 12, 12, 0],
  jiujie: [16, 0, 60, 0, 12, 12],
  daleiyin: [24, 0, 8, 20, 12, 36],
  bailu: [24, 0, 20, 0, 40, 16],
} as const;
type School = keyof typeof builds;
export type Investment =
  'bare' | 'developing' | 'normal' | 'advanced' | 'maxGear';

// 只替换定标玩家，塔层原有冻结样本和线上敌人都不读取这些参数。
export function balancePlayer(
  school: School,
  realm: RealmType,
  investment: Investment,
  roll = 0,
  stage: '中期' | '圆满' = '圆满',
) {
  const player = towerReferenceBuild(school, realm, stage, 0);
  const i = REALM_ORDER[realm];
  const budget = getRealmStageUnallocatedAttributeBudget(realm, stage);
  const natural = getRealmStageNaturalAttributeValue(realm, stage);
  const points = builds[school].map((w) => Math.floor((budget * w) / 100));
  points[0] += budget - points.reduce((s, n) => s + n, 0);
  const [vitality, strength, spirit, endurance, speed, willpower] = points.map(
    (p) => p + natural,
  );
  player.cultivator.attributes = {
    vitality,
    strength,
    spirit,
    endurance,
    speed,
    willpower,
  };
  const body = player.cultivator.condition!.tracks.bodyCultivation!;
  const cap = getBodyCultivationLevelCapByCultivationRealm(realm);
  const normal = [6, 10, 15, 20, 30, 36, 44, 48, 52][i];
  const training = {
    bare: normal,
    developing: Math.floor(normal / 2),
    normal,
    advanced: Math.ceil((cap + normal) / 2),
    maxGear: cap,
  }[investment];
  for (const track of Object.values(body.tracks)) track.level = training;
  body.realm = BODY_CULTIVATION_PACK.realms.findLast(
    (row) =>
      row.totalLevel <= training * 5 &&
      REALM_ORDER[row.minCultivationRealm] <= i,
  )!.realm;
  if (investment === 'bare')
    return { ...player, equipment: {}, beasts: undefined };
  const equipmentLevel = i * 20 + 10;
  const max = daoFormationMaxLevel(equipmentLevel);
  const holes = {
    developing: [],
    normal: [i + 2],
    advanced: [max, i + 2],
    maxGear: [max, max],
  }[investment];
  const pattern = {
    weapon: {
      lingxiao: 'physicalAtk',
      jiujie: 'magicAtk',
      daleiyin: 'healPower',
      bailu: 'sealHit',
    }[school],
    head: school === 'lingxiao' ? 'physicalAtk' : 'physicalDef',
    armor: school === 'daleiyin' ? 'healPower' : 'maxHp',
    necklace: school === 'jiujie' ? 'magicAtk' : 'magicDef',
    belt: school === 'bailu' ? 'speed' : 'maxHp',
    footwear: 'speed',
  };
  for (const [j, t] of DAO_EQUIPMENT_TEMPLATES_V1.entries()) {
    const item = generateDaoEquipmentV1({
      id: 'sample-' + j,
      templateId: t.id,
      equipmentLevel,
      baseQuality:
        investment === 'maxGear' ? 1 : investment === 'advanced' ? 0.5 : 0,
      seed: (100 + j + roll * 2654435761) >>> 0,
      createdAt: '2026-09-19T00:00:00Z',
      generatorVersion: DAO_EQUIPMENT_GENERATOR_VERSION,
    });
    if (!item.ok) throw new Error(JSON.stringify(item.diagnostics));
    const patternId = DAO_FORMATION_INSCRIPTIONS_V1.find(
      (p) => p.attr === pattern[t.slot] && p.allowedSlots.includes(t.slot),
    )!.id;
    holes.forEach((level, index) => {
      item.instance.formationInscriptions[index] = { patternId, level };
    });
    player.equipment[t.slot] = item.instance;
  }
  return player;
}

const mixed = ['assistant.sumuzhe', 'assistant.huolinger', 'assistant.yuanyao'];
export const lineups = {
  solo: [],
  single: mixed.slice(0, 1),
  pair: mixed.slice(0, 2),
  mixed,
  control: [mixed[0], mixed[2], 'assistant.sipopo'],
  guard: [mixed[0], mixed[2], 'assistant.maye'],
  sustain: ['assistant.yaoshi', 'assistant.xiaoyixian', mixed[2]],
};
export function weeklyTeam(school: School) {
  const free = weeklyAssistants('2026-09-21', []);
  return recommendAssistants(
    ASSISTANT_PACK.characters.map((c) => ({
      ...c,
      ...assistantAccess(c, free, []),
    })),
    school,
  ).map((c) => c.id);
}

type Host = CombatV6PveHostSession & {
  trace(): Pick<CombatV6EncounterTraceV1, 'skills' | 'statusDefs' | 'events'>;
};
export function measureBattle(host: Host, defend = false, roundLimit = 40) {
  const { skills, statusDefs } = host.trace();
  const enemies = host.state.units.filter((u) => u.side === 1);
  const core = enemies.find((u) => u.slot === 0)!;
  const hp = new Map(enemies.map((u) => [u.id, u.attrs.hp]));
  let rounds = 0;
  while (!host.finished && rounds < roundLimit) {
    const commands = defend
      ? host.controlledCommandOptions().map(({ unitId }) => ({
          unitId,
          command: { type: 'defend' as const },
        }))
      : automaticCommands(
          host.state,
          host.playerId,
          skills,
          (id) => host.currentCommands(id),
          {
            statusDefs,
            strategies: { [host.playerId]: host.playerAutoStrategy },
          },
        );
    if (commands.length) host.submitGroup(commands);
    host.resolveRound();
    rounds++;
  }
  const actor = host.state.units.find((u) => u.id === host.playerId)!;
  let damage = 0,
    assistantDamage = 0,
    assistantHealing = 0,
    downed = false;
  const coreSkills = new Set<string>();
  for (const e of host.trace().events) {
    if (e.type === 'unitDowned' && e.unitId === host.playerId) downed = true;
    if (
      e.type === 'actionStart' &&
      e.unitId === core.id &&
      e.command.type === 'skill'
    )
      coreSkills.add(e.command.skillId);
    if (e.type === 'heal' && e.sourceId.startsWith('assistant.'))
      assistantHealing += e.amount;
    if (e.type === 'unitRevived' && hp.has(e.unitId)) hp.set(e.unitId, e.hp);
    if (e.type === 'damage' && hp.has(e.targetId)) {
      const effective = Math.min(hp.get(e.targetId)!, e.amount);
      damage += effective;
      if (e.sourceId.startsWith('assistant.')) assistantDamage += effective;
    }
    if ('hpAfter' in e && 'targetId' in e && hp.has(e.targetId))
      hp.set(e.targetId, e.hpAfter);
  }
  return {
    won: host.state.result?.winner === 0,
    unfinished: !host.finished,
    rounds,
    downed,
    coreSkills,
    hp: actor.attrs.hp / actor.attrs.maxHp,
    mp: actor.attrs.mp / actor.attrs.maxMp,
    assistantShare: damage ? assistantDamage / damage : 0,
    assistantHealing,
  };
}

export function summarizeBattles(samples: ReturnType<typeof measureBattle>[]) {
  if (!samples.length) throw new Error('缺少战斗样本');
  const rounds = samples.map((s) => s.rounds).sort((a, b) => a - b);
  const mean = (value: (s: (typeof samples)[number]) => number) =>
    samples.reduce((n, s) => n + value(s), 0) / samples.length;
  return {
    fights: samples.length,
    wins: samples.filter((s) => s.won).length,
    unfinished: samples.filter((s) => s.unfinished).length,
    median:
      (rounds[Math.floor((rounds.length - 1) / 2)] +
        rounds[Math.floor(rounds.length / 2)]) /
      2,
    rounds: mean((s) => s.rounds),
    downed: samples.filter((s) => s.downed).length,
    casts: samples.filter((s) => s.coreSkills.size).length,
    hp: mean((s) => s.hp),
    mp: mean((s) => s.mp),
    assistantShare: mean((s) => s.assistantShare),
    assistantHealing: mean((s) => s.assistantHealing),
  };
}
