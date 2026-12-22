import { getMysteryTemplate } from '@daoyou/game-content/dungeon/scenarios';
import type {
  MysteryCaseFile,
  MysteryRecord,
  MysteryScenarioTemplate,
} from '@daoyou/game-domain/dungeon/mystery';
import {
  mysteryConfrontationTarget,
  projectMysteryView,
} from '@daoyou/game-rules/dungeon/mystery';
import { stripLegacyParty, type DungeonState } from '../flow/types.js';

export function requireMysteryTemplate(id: string): MysteryScenarioTemplate {
  const template = getMysteryTemplate(id);
  if (!template) throw new Error(`剧本模板不存在：${id}`);
  return template;
}

export function isKeyClue(caseFile: MysteryCaseFile, clueId: string) {
  return caseFile.clues.some((c) => c.id === clueId && c.key);
}

/** 案卷含隐藏真相，下发前一律替换为玩家投影。 */
export function toClientDungeonState(state: DungeonState): DungeonState {
  state = stripLegacyParty(state);
  if (!state.mystery) return state;
  const { mystery, ...rest } = state;
  return {
    ...rest,
    mysteryView: projectMysteryView(
      mystery,
      requireMysteryTemplate(mystery.templateId),
    ),
  };
}

function isDungeonState(value: unknown): value is DungeonState {
  return Boolean(
    value &&
    typeof value === 'object' &&
    ('mystery' in value || 'exorcism' in value),
  );
}

/** 处理命令结果中可能携带完整状态的字段。 */
export function toClientDungeonResult<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  const result = { ...(value as Record<string, unknown>) };
  if (isDungeonState(result.state))
    result.state = toClientDungeonState(result.state);
  const callback = result.callbackData as Record<string, unknown> | undefined;
  if (callback && isDungeonState(callback.dungeonState)) {
    result.callbackData = {
      ...callback,
      dungeonState: toClientDungeonState(callback.dungeonState),
    };
  }
  return result as T;
}

/** 抉择题：玩家的选择，以及调停是否有揭穿中间人作为底气。 */
function judgementContext(mystery: MysteryRecord) {
  const template = requireMysteryTemplate(mystery.templateId);
  const judged = template.questions.filter((q) => q.judgement);
  if (judged.length === 0 || !mystery.result) return {};
  return {
    choices: Object.fromEntries(
      judged.map((q) => [
        q.prompt,
        mystery.caseFile.questions
          .find((x) => x.id === q.id)
          ?.options?.find((o) => o.id === mystery.result!.answers[q.id])
          ?.label ?? null,
      ]),
    ),
    brokerExposed: mystery.run.flags.includes('broker_exposed'),
  };
}

function finaleOpponent(mystery: MysteryRecord) {
  const template = requireMysteryTemplate(mystery.templateId);
  const role = template.finale?.role;
  if (role === 'manifest') return mystery.caseFile.manifest?.name ?? null;
  if (role === 'opposed')
    return (
      mysteryConfrontationTarget(
        mystery.caseFile,
        template,
        mystery.result?.answers ?? {},
        mystery.run,
      )?.name ?? null
    );
  return mystery.caseFile.npcs.find((n) => n.role === role)?.name ?? null;
}

/** 结局叙事的输入：只给已发生的事实与评分结论。 */
export function mysteryEndingContext(mystery: MysteryRecord) {
  const { caseFile, run, result } = mystery;
  const template = requireMysteryTemplate(mystery.templateId);
  return {
    mode: 'mystery',
    title: caseFile.title,
    caseType: template.name,
    // 未结案时，撤离文案只依据玩家已知的进展，不向模型提供隐藏真相。
    ...(result
      ? { truth: caseFile.truth }
      : {
          location: caseFile.rooms.find((room) => room.id === run.location)
            ?.name,
          knownClues: caseFile.clues
            .filter((clue) => run.clues.includes(clue.id))
            .map((clue) => clue.name),
        }),
    deduction: result
      ? {
          correct: result.correct,
          answers: Object.fromEntries(
            template.questions
              .filter((question) => !question.judgement)
              .map((question) => {
                const answer = result.answers[question.id];
                const label =
                  caseFile.questions
                    .find((entry) => entry.id === question.id)
                    ?.options?.find((option) => option.id === answer)?.label ??
                  caseFile.npcs.find((npc) => npc.id === answer)?.name ??
                  caseFile.clues.find((clue) => clue.id === answer)?.name ??
                  answer;
                return [question.id, label];
              }),
          ),
          tier: result.tier,
          branches: result.branches.map(
            (id) =>
              template.branches.find((branch) => branch.id === id)?.label ?? id,
          ),
          confrontation: result.confrontation ?? null,
          opponent: finaleOpponent(mystery),
          ...judgementContext(mystery),
        }
      : null,
    recentEvents: run.log
      .slice(-12)
      // 已结案的线索与对话由真相和作答覆盖；未结案时仍保留调查所得的具体含义。
      // 保留事件、机关/物品操作、局面变化及战斗反馈的完整文本，避免改变已发生的后果。
      .filter(
        (entry) =>
          entry.kind !== 'scene' &&
          entry.kind !== 'hint' &&
          entry.kind !== 'omen' &&
          (!result || (entry.kind !== 'speech' && entry.kind !== 'clue')),
      )
      .map((entry) =>
        entry.speaker ? `${entry.speaker}：${entry.text}` : entry.text,
      ),
  };
}
