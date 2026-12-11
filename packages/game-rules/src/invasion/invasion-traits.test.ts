import { statusesOf } from '@daoyou/combat-core/units';
import { INVASION_ENEMY_CONTENT } from '@daoyou/game-content/invasion';
import {
  YOUDU_SKILL_ID,
  YOUDU_STATUS_ID,
  YOUDU_V6_DEFINITION,
} from '@daoyou/game-content/sects/youdu';
import { expect, it } from 'vitest';
import { arenaBattle } from '../combat/arena.js';
import { chooseEnemyCommand } from '../combat/enemies/commands.js';
import { compileInvasionEncounter } from './encounter.js';

const { catalog } = INVASION_ENEMY_CONTENT;

it('同波的物理怪独立抽取灵觉，只有抽中的怪能攻击幽影遁中的目标', () => {
  const samples = Array.from({ length: 48 }, (_, seed) =>
    compileInvasionEncounter('渡劫', 19, seed),
  );
  const perception = 'beast.perception';
  const claws = samples.flatMap((encounter) =>
    encounter.units.flatMap((npc) =>
      encounter.sources[npc.id].id === 'claw' ? [{ encounter, npc }] : [],
    ),
  );
  const withPerception = claws.find(({ npc }) =>
    npc.passives?.includes(perception),
  );
  const withoutPerception = claws.find(
    ({ npc }) => !npc.passives?.includes(perception),
  );
  if (!withPerception || !withoutPerception)
    throw new Error('同一物理模板应可抽到有、无灵觉的实例');
  expect(
    samples.some(({ units }) =>
      units.every(({ passives }) => !passives?.includes(perception)),
    ),
  ).toBe(true);

  const { definition: stealth } = YOUDU_V6_DEFINITION.skills.find(
    ({ definition }) => definition.id === YOUDU_SKILL_ID.Stealth,
  )!;
  const player = {
    id: 'youdu',
    name: '幽都弟子',
    kind: 'player' as const,
    side: 0 as const,
    level: 170,
    attrs: { hp: 100000, mp: 10000, speed: 10000 },
    skills: [stealth.id],
  };

  for (const { encounter, npc } of [withPerception, withoutPerception]) {
    const detects = npc.passives?.includes(perception) ?? false;
    const displayed = encounter.appearances[npc.id].enemyHints?.actions.some(
      (hint) => hint.startsWith('灵觉'),
    );
    expect(Boolean(displayed)).toBe(detects);
    const battle = arenaBattle({
      seed: 7,
      invasion: { teamId: 'test', wave: 19, endsAt: 0 },
      skills: [...encounter.skills, stealth],
      statusDefs: [...encounter.statusDefs, ...YOUDU_V6_DEFINITION.statuses],
      units: [player, npc],
    });
    battle.submit(player.id, {
      type: 'skill',
      skillId: stealth.id,
      targets: [player.id],
    });
    battle.submit(npc.id, { type: 'defend' });
    battle.lockAndResolve();
    const options = battle.queryCommands(npc.id);
    expect(options.attackTargetIds).toEqual(detects ? [player.id] : []);
    const action = chooseEnemyCommand(
      battle.snapshot(),
      battle.unit(npc.id),
      encounter.plans[npc.id],
      options,
    )!;
    expect(action).toEqual(
      detects
        ? { type: 'skill', skillId: 'hunt.minion.strike', targets: [player.id] }
        : { type: 'defend' },
    );
    battle.submit(player.id, { type: 'defend' });
    battle.submit(npc.id, action);
    battle.lockAndResolve();
    expect(battle.unit(player.id).attrs.hp < player.attrs.hp).toBe(detects);
    expect(statusesOf(battle.unit(player.id))).toContainEqual(
      expect.objectContaining({ id: YOUDU_STATUS_ID.Stealth }),
    );
  }
});
