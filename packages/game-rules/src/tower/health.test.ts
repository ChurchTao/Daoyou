import { createBattle } from '@daoyou/combat-core/session';
import { LINGXIAO_V6_DEFINITION } from '@daoyou/game-content/sects/lingxiao';
import { JIUJIE_SKILL_ID } from '@daoyou/game-content/sects/jiujie';
import { getRealmStageNaturalAttributeValue, getRealmStageUnallocatedAttributeBudget } from '../progression/attributes.js';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { type TowerBlessings } from '@daoyou/game-domain/tower';
import { expect, it } from 'vitest';
import { automaticCommands } from '../combat/auto.js';
import { buildTowerBlessingChoices } from './helpers.js';
import { createTowerHost } from './host.js';
import { towerReferenceBuild } from './reference-fixtures.js';
import { getTowerSeasonMeta } from './season.js';
import { createTowerWeek, TOWER_ENCOUNTERS } from './weekly.js';

const week = createTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));

it('代表楼层给玩家留出行动窗口并在三十回合内结束', () => {
  const sect = 'jiujie';
  const seed = 42;
  const priorities = [
    'spell', 'edge', 'crit', 'beast', 'iron', 'shell', 'vigor', 'haste', 'mend',
  ];
  for (const [realm, floor, min] of [
    ['金丹', 1, 2],
    ['金丹', 5, 3],
    ['渡劫', 20, 5],
  ] as const) {
    const player = towerReferenceBuild(sect, realm);
    const blessings: TowerBlessings = {};
    for (let clearedFloor = 0; clearedFloor < floor; clearedFloor++) {
      const chosen = buildTowerBlessingChoices({
        runId: `health-${sect}-${seed}`,
        clearedFloor,
        blessings,
        hasBeasts: true,
      }).sort(
        (a, b) => priorities.indexOf(a.id) - priorities.indexOf(b.id),
      )[0];
      if (chosen) blessings[chosen.id] = chosen.nextStacks;
    }
    const selected = {
      ...week,
      floors: week.floors.map((row) =>
        row.floor === floor
          ? {
              ...row,
              combinationId: 'warrior-armor-charge',
              formationId: 'solo' as const,
            }
          : row,
      ),
    };
    const host = createTowerHost(player, realm, floor, blessings, selected, seed);
    for (let turn = 0; turn < 30 && !host.finished; turn++) {
      const { input } = host.runtimeSnapshot();
      const commands = automaticCommands(
        host.state,
        host.playerId,
        input.skills ?? [],
        (id) => host.currentCommands(id),
        { statusDefs: input.statusDefs },
      );
      const command = commands.find((entry) => entry.unitId === host.playerId);
      const choice = host.preselectCommands(host.playerId).skills.find(
        (skill) => skill.skillId === JIUJIE_SKILL_ID.ThunderPrison && skill.canExecuteNow,
      );
      if (command && choice?.selectableTargetIds.length) {
        command.command = {
          type: 'skill',
          skillId: choice.skillId,
          targets: choice.selectableTargetIds.slice(0, choice.targetCount),
        };
      }
      host.submitGroup(commands);
      host.resolveRound();
    }
    expect(host.finished, `${realm}/${floor}`).toBe(true);
    expect(host.trace().rounds.length, `${realm}/${floor}`).toBeGreaterThanOrEqual(min);
  }
});

it('满血第 20 层候选首领扛得住断尘三剑与无敌四剑的开局暴击', () => {
  const skillId = 'lingxiao.skill.triple';
  for (const [stage, fourthStrike] of [['中期', false], ['圆满', true]] as const) {
    const player = towerReferenceBuild('lingxiao', '渡劫', stage);
    const attributes = player.cultivator.attributes!;
    const natural = getRealmStageNaturalAttributeValue('渡劫', stage);
    const budget = getRealmStageUnallocatedAttributeBudget('渡劫', stage);
    for (const attr of Object.keys(attributes) as (keyof typeof attributes)[]) {
      attributes[attr] = natural + Math.floor(budget / 6);
    }
    attributes.vitality += budget % 6;
    player.beasts = undefined;
    if (fourthStrike) {
      const progress = player.sect!;
      progress.meridianDepth = 7;
      progress.meridianLoadouts[0].nodeIds = LINGXIAO_V6_DEFINITION.paths[0].nodes
        .filter(node => node.slot === 2)
        .map(node => node.id);
    }
    for (const encounter of TOWER_ENCOUNTERS) {
      const chosen = { ...week, floors: week.floors.map(row =>
        row.floor === 20 ? { ...row, ...encounter } : row) };
      const host = createTowerHost(player, '渡劫', 20, { might: 3 }, chosen, 42);
      const { input } = host.runtimeSnapshot();
      const attacker = input.units.find(unit => unit.id === host.playerId)!;
      attacker.attrs = { ...attacker.attrs, critRate: 1, speed: 10000 };
      const max = daoyouRulesetV6.formulas.physicalFluctuationMax!;
      const battle = createBattle({ ...input, ruleset: {
        ...daoyouRulesetV6,
        formulas: { ...daoyouRulesetV6.formulas, normalAttackHitChance: () => 1,
          physicalFluctuationMin: max, physicalFluctuationMax: max },
      } });
      const bossId = 'tower.enemy.0';
      for (const enemy of battle.state.units.filter(unit => unit.side === 1)) {
        battle.submit(enemy.id, { type: 'attack', target: host.playerId });
      }
      battle.submit(host.playerId, { type: 'skill', skillId, targets: [bossId] });
      battle.lockAndResolve();
      const hits = battle.log().filter(event => event.type === 'hit' && event.sourceId === host.playerId && event.targetId === bossId);
      expect({ hits: hits.length, alive: battle.unit(bossId).attrs.hp > 0 }, stage + '/' + encounter.id)
        .toEqual({ hits: fourthStrike ? 4 : 3, alive: true });
      expect(hits.every(hit => hit.type === 'hit' && hit.crit)).toBe(true);
    }
  }
});
