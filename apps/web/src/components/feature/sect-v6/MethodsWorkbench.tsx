import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { methodLevelCap, methodTrainingCost } from '@daoyou/game-rules/sects';
import {
  SECT_PANEL_LABELS,
  levelPanelValue,
  sectSkillCatalog,
} from '@daoyou/game-rules/sects/presentation';
import { useMemo, useState } from 'react';
import { SkillDescription } from '../skills/SkillDescription';
import {
  actionProblem,
  actionReference,
  type SectWorkspaceProps,
} from './actions';

export function MethodsWorkbench({ view, pending, act }: SectWorkspaceProps) {
  const progress = view.progress!;
  const definition = COMBAT_V6_SECT_DEFINITIONS[progress.sectId];
  const [methodId, setMethodId] = useState(
    () =>
      definition.methods.find((method) => method.isPrimary)?.id ??
      definition.methods[0].id,
  );
  const [skillId, setSkillId] = useState<string>();
  const method = definition.methods.find((entry) => entry.id === methodId)!;
  const level = progress.methods[method.id];
  const catalog = useMemo(
    () => sectSkillCatalog(progress, view.characterLevel),
    [progress, view.characterLevel],
  );
  const skills = catalog.filter(
    (entry) =>
      entry.methodId === method.id &&
      (!entry.passive ||
        definition.skills.some((skill) => skill.definition.id === entry.id)),
  );
  const skill = skills.find((entry) => entry.id === skillId) ?? skills[0];
  const singleAction = {
    ...actionReference(view),
    action: 'train' as const,
    methodId,
  };
  const problem = actionProblem(view, singleAction);
  const cap = methodLevelCap(view.characterLevel);
  const allowedCap = method.isPrimary
    ? cap
    : Math.min(
        cap,
        progress.methods[
          definition.methods.find((entry) => entry.isPrimary)!.id
        ],
      );
  const singleCost =
    level < allowedCap ? methodTrainingCost(level + 1) : undefined;
  let fastSteps = 0;
  let spentExp = 0;
  let spentStones = 0;
  let spentInsight = 0;
  for (let next = level + 1; next <= Math.min(level + 10, allowedCap); next++) {
    const step = methodTrainingCost(next);
    if (
      spentExp + step.cultivationExp > view.resources.cultivationExp ||
      spentStones + step.spiritStones > view.resources.spiritStones ||
      spentInsight + step.comprehensionInsight >
        view.resources.comprehensionInsight
    )
      break;
    spentExp += step.cultivationExp;
    spentStones += step.spiritStones;
    spentInsight += step.comprehensionInsight;
    fastSteps++;
  }
  const fastAction = { ...singleAction, targetLevel: level + fastSteps };
  const panels = [...(method.panel ? [method.panel] : []), ...(method.additionalPanels ?? [])];
  return (
    <div className="mt-4 grid gap-5 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-6">
      <nav
        className="border-ink/10 grid grid-cols-3 content-start gap-1 border-b pb-3 md:grid-cols-1 md:border-r md:border-b-0 md:pr-4 md:pb-0"
        aria-label="宗门心法"
      >
        {definition.methods.map((entry) => (
          <button
            type="button"
            key={entry.id}
            className="text-ink-secondary hover:bg-ink/5 hover:text-ink aria-pressed:bg-crimson/8 aria-pressed:text-crimson focus-visible:outline-crimson/60 w-full cursor-pointer px-2 py-3 text-center text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none md:text-left"
            aria-pressed={entry.id === methodId}
            onClick={() => {
              setMethodId(entry.id);
              setSkillId(undefined);
            }}
          >
            <span>
              <span className="mb-1 block text-xs leading-relaxed md:text-sm">
                {entry.name.replace(/[《》]/g, '')}
              </span>
              <span className="text-ink-secondary text-xs leading-relaxed">
                {progress.methods[entry.id]}级
                {entry.isPrimary ? ' · 主心法' : ''}
              </span>
            </span>
          </button>
        ))}
      </nav>
      <section className="flex min-w-0 flex-col" aria-label={method.name}>
        <div className="flex flex-wrap items-center gap-2 [&>h3]:text-base [&>h3]:font-medium">
          <h3>{method.name.replace(/[《》]/g, '')}</h3>
          {method.isPrimary ? (
            <span className="text-ink-secondary text-xs">主心法</span>
          ) : null}
        </div>
        {method.description ? (
          <p className="text-ink-secondary mt-3 text-sm leading-7">
            <SkillDescription text={method.description} />
          </p>
        ) : null}
        <p className="text-ink-secondary mt-2 text-sm leading-7">
          {panels.length
            ? `研习提升${panels.map((panel) => SECT_PANEL_LABELS[panel.attr] ?? panel.attr).join('、')}，并精进关联神通。`
            : '研习精进此卷关联的宗门神通。'}
        </p>
        {panels.map((panel) => (
          <div
            key={panel.attr}
            className="mt-4 flex items-center gap-6 py-4 md:gap-8 [&_strong]:mt-1 [&_strong]:block [&_strong]:font-mono [&_strong]:text-2xl [&_strong]:font-normal"
            aria-live="polite"
          >
            <div>
              <span className="text-ink-secondary text-xs leading-relaxed">
                {SECT_PANEL_LABELS[panel.attr] ?? panel.attr} · 当前贡献
              </span>
              <strong>+{levelPanelValue(panel.attr, panel.value, level)}</strong>
            </div>
            {level < allowedCap ? (
              <>
                <span className="text-ink-secondary" aria-hidden="true">
                  →
                </span>
                <div>
                  <span className="text-ink-secondary text-xs leading-relaxed">
                    研习至{level + 1}级
                  </span>
                  <strong className="text-crimson">
                    +{levelPanelValue(panel.attr, panel.value, level + 1)}
                  </strong>
                </div>
              </>
            ) : (
              <span className="text-ink-secondary text-xs leading-relaxed">
                已达当前上限
              </span>
            )}
          </div>
        ))}
        <div className="flex-1 pt-5">
          <p className="text-ink-secondary mb-3 text-xs">关联神通</p>
          <div className="mb-4 flex flex-wrap gap-2" aria-label="关联神通">
            {skills.map((entry) => (
              <button
                type="button"
                key={entry.id}
                aria-pressed={entry.id === skill?.id}
                onClick={() => setSkillId(entry.id)}
                className="focus-visible:outline-crimson/60 text-ink-secondary hover:text-crimson aria-pressed:border-crimson/60 aria-pressed:text-crimson min-h-10 cursor-pointer border-b border-transparent px-1.5 py-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
              >
                {entry.name}
              </button>
            ))}
          </div>
          {skill ? (
            <section aria-live="polite">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                {skill.name}
                <span className="text-ink-secondary text-xs">
                  {skill.passive ? '被动' : '神通'}
                </span>
                <span className="text-ink-secondary text-xs leading-relaxed">
                  {skill.level}级
                </span>
              </div>
              {!skill.available ? (
                <p className="text-ink-secondary text-xs leading-relaxed">
                  {skill.requirement}
                </p>
              ) : null}
              <p className="text-ink-secondary mt-2 leading-7 whitespace-pre-line">
                <SkillDescription text={skill.description} />
              </p>
            </section>
          ) : (
            <ContentState kind="empty">此卷暂无关联神通。</ContentState>
          )}
        </div>
        <footer className="border-ink/10 mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <div className="space-y-1 text-xs leading-relaxed">
            {singleCost ? (
              <p>
                研习1级：{singleCost.cultivationExp.toLocaleString()} 修为 ·{' '}
                <SpiritStones amount={singleCost.spiritStones} />
              </p>
            ) : null}
            {fastSteps > 1 ? (
              <p>
                研习{fastSteps}级：{spentExp.toLocaleString()} 修为 ·{' '}
                <SpiritStones amount={spentStones} />
              </p>
            ) : null}
            <span
              className={
                problem
                  ? 'text-crimson'
                  : 'text-ink-secondary text-xs leading-relaxed'
              }
            >
              {problem ?? `当前${level}级 · 上限${allowedCap}级`}
            </span>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="primary"
              className="focus-visible:outline-crimson/60 min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none"
              disabled={pending || !!problem}
              loading={pending}
              loadingLabel="研习中……"
              onClick={() => void act(singleAction)}
            >
              研习1级
            </Button>
            {fastSteps > 1 ? (
              <Button
                type="button"
                variant="primary"
                className="focus-visible:outline-crimson/60 min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none"
                disabled={pending || !!problem}
                loading={pending}
                loadingLabel="研习中……"
                onClick={() => void act(fastAction)}
              >
                研习{fastSteps}级
              </Button>
            ) : null}
          </div>
        </footer>
      </section>
    </div>
  );
}
