import type { AutoDecision } from '@daoyou/contracts/combat/auto';
import {
  automaticCommands,
  type AutoOptions,
} from '@daoyou/game-rules/combat/auto';
import { redis } from '@server/lib/redis/index.js';

const key = (owner: string) => `combat:v6:auto:last:${owner}`;
export async function readAutoDecision(
  owner: string,
): Promise<AutoDecision | null> {
  const raw = await redis.get(key(owner));
  return raw ? JSON.parse(raw) : null;
}
// Only the authenticated owner's last accepted AUTO. Never attach private rule text to a command or replay.
export function autoDecision(owner: string, battleId: string) {
  let decision: AutoDecision | undefined;
  function choose(
    state: Parameters<typeof automaticCommands>[0],
    unitId: string,
    skills: Parameters<typeof automaticCommands>[2],
    query: Parameters<typeof automaticCommands>[3],
    options: AutoOptions,
  ) {
    const traces = new Map<
      string,
      Parameters<NonNullable<AutoOptions['explainRules']>>[0]
    >();
    const commands = automaticCommands(state, unitId, skills, query, {
      ...options,
      explainRules: (t) => traces.set(t.unitId, t),
    });
    const plan = options.strategies?.[unitId]?.plan;
    const name = (id: string) =>
      state.units.find((u) => u.id === id)?.name ?? '目标';
    const entries = commands.flatMap(({ unitId: id, command: c }) => {
      const u = state.units.find((v) => v.id === id);
      if (!u || u.command) return [];
      const policy =
        u.kind === 'pet'
          ? (plan?.beasts.byInstance[id.replace(/^beast:/, '')] ??
            plan?.beasts.common)
          : plan?.character;
      const trace = traces.get(id);
      function label(ruleId: string) {
        const i = policy?.rules.findIndex((r) => r.id === ruleId) ?? -1;
        return i >= 0
          ? `第 ${i + 1} 条 ${policy?.rules[i].title ?? ''}`
          : ruleId === 'fallback'
            ? '兜底'
            : '快捷倾向';
      }
      const action =
        c.type === 'skill'
          ? ((
              u.skillOverrides[c.skillId] ??
              skills.find((s) => s.id === c.skillId)
            )?.name ?? '技能')
          : c.type === 'attack'
            ? '普通攻击'
            : c.type === 'protect'
              ? '保护'
              : c.type === 'summon'
                ? '召唤'
                : '防御';
      const targets =
        c.type === 'skill'
          ? c.targets
          : c.type === 'summon'
            ? [c.petId]
            : 'target' in c && c.target
              ? [c.target]
              : [];
      return [
        {
          name: u.name,
          action,
          targets: targets.map(name),
          matched: trace?.matched ? label(trace.matched) : undefined,
          fallback:
            trace?.fallback ??
            (trace?.matched ? undefined : u.kind === 'pet' ? 'smart' : 'sect'),
          skipped:
            trace?.skipped.map((s) => ({
              rule: label(s.ruleId),
              reason: s.reason,
            })) ?? [],
        },
      ];
    });
    if (entries.length) decision = { battleId, round: state.round, entries };
    return commands;
  }
  async function accepted() {
    if (!decision) return;
    // A later round may have committed while this request was waiting on I/O.
    try {
      await redis.eval(
        `local last=redis.call('GET',KEYS[1])
 if last then local old=cjson.decode(last)
 if old.battleId==ARGV[1] and old.round>=tonumber(ARGV[2]) then return 0 end end
 redis.call('SET',KEYS[1],ARGV[3],'EX',86400) return 1`,
        1,
        key(owner),
        battleId,
        decision.round,
        JSON.stringify(decision),
      );
    } catch {
      console.warn('[combat-auto] 无法保存选择说明');
    }
  }
  return { choose, accepted };
}
