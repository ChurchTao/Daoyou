import {
  AlertDialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Button } from '@app/components/design-system/button';
import { formatRatioPercent } from '@daoyou/game-rules/presentation/numbers';

import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { type MeridianNodeDefV6 } from '@daoyou/game-domain/combat';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import {
  automaticMeridianNodes,
  canSelectMeridianNode,
  connectedMeridianSelection,
  MERIDIAN_LEVELS,
  meridianNodesConnect,
  meridianUnlockCost,
  toggleMeridianNode,
} from '@daoyou/game-rules/sects';
import {
  levelPanelValue,
  SECT_PANEL_LABELS,
  sectSkillCatalog,
} from '@daoyou/game-rules/sects/presentation';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';
import { SkillDescription } from '../skills/SkillDescription';
import {
  actionProblem,
  actionReference,
  type SectWorkspaceProps,
} from './actions';
import { CostText } from './CostText';

const compactQuery = '(max-width: 767px)';
function subscribeCompact(callback: () => void) {
  const query = window.matchMedia(compactQuery);
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}
const readCompact = () => window.matchMedia(compactQuery).matches;
const readServerCompact = () => false;
const layerNames = ['一', '二', '三', '四', '五', '六', '七'];

export function MeridianEditor({
  view,
  pending,
  act,
  onExit,
}: SectWorkspaceProps & { onExit: () => void }) {
  const progress = view.progress!;
  const definition = COMBAT_V6_SECT_DEFINITIONS[progress.sectId];
  const [pathId, setPathId] = useState(progress.activePathId);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [focusedId, setFocusedId] = useState<string>();
  const [detailOpen, setDetailOpen] = useState(false);
  const [leaving, setLeaving] = useState<string>();
  const [unlock, setUnlock] = useState(false);
  const compact = useSyncExternalStore(
    subscribeCompact,
    readCompact,
    readServerCompact,
  );
  const path = definition.paths.find((entry) => entry.id === pathId)!;
  const original = connectedMeridianSelection(
    path,
    progress.meridianLoadouts.find((entry) => entry.pathId === pathId)!.nodeIds,
  );
  const nodes = draft ?? original;
  const learnedRewards = new Set(automaticMeridianNodes(path, progress.meridianDepth, nodes).map(node => node.id));
  const dirty =
    nodes.length !== original.length ||
    nodes.some((id) => !original.includes(id));
  const focused =
    path.nodes.find((node) => node.id === focusedId) ??
    path.nodes.find((node) => original.includes(node.id)) ??
    path.nodes[0];
  const selectedByLayer = MERIDIAN_LEVELS.map((_, index) =>
    path.nodes.find(
      (node) => node.layer === index + 1 && nodes.includes(node.id),
    ),
  );
  const connections = selectedByLayer.slice(0, -1).flatMap((from, index) => {
    if (!from) return [];
    const next = selectedByLayer[index + 1];
    if (next) return [{ from, to: next }];
    if (!path.requiresConnectedNodes) return [];
    return path.nodes
      .filter(
        (to) =>
          to.layer <= progress.meridianDepth && meridianNodesConnect(from, to),
      )
      .map((to) => ({ from, to }));
  });
  const skillDetails = useMemo(
    () =>
      new Map(
        sectSkillCatalog(progress, view.characterLevel).map((skill) => [
          skill.id,
          skill,
        ]),
      ),
    [progress, view.characterLevel],
  );
  const skillNames = new Map(
    [
      ...definition.skills,
      ...(path.grantSkills ?? []),
      ...(path.foundationPassives ?? []),
      ...path.nodes.flatMap((node) => [
        ...(node.grantSkills ?? []),
        ...(node.passives ?? []),
      ]),
    ].map((skill) => [skill.definition.id, skill.definition.name]),
  );
  const blocker = useBlocker(dirty && !pending);
  const confirmingLeave = !!leaving || blocker.state === 'blocked';
  useBeforeUnload((event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  function leave(target: string) {
    if (target === 'exit') onExit();
    else {
      setPathId(target);
      setDraft(null);
      setFocusedId(undefined);
      setDetailOpen(false);
    }
    setLeaving(undefined);
  }
  const ref = actionReference(view);
  const save = { ...ref, action: 'save' as const, pathId, nodeIds: [...nodes] };
  const activate = { ...ref, action: 'activate' as const, pathId };
  const unlockAction = { ...ref, action: 'unlock' as const };
  const locked = pending || !!view.blockedReason;
  const saveProblem = dirty ? actionProblem(view, save) : null;
  const unlockProblem =
    progress.meridianDepth < 7 ? actionProblem(view, unlockAction) : null;
  function chooseNode() {
    setDraft(toggleMeridianNode(path, nodes, focused));
    setDetailOpen(false);
  }
  const details = (
    <NodeDetails
      node={focused}
      selected={nodes.includes(focused.id) || learnedRewards.has(focused.id)}
      terminalRewardsOnSelection={path.terminalRewardsOnSelection === true}
      depth={progress.meridianDepth}
      characterLevel={view.characterLevel}
      pathName={path.name}
      skillNames={skillNames}
      skillDetails={skillDetails}
      locked={locked}
      reachable={canSelectMeridianNode(path, nodes, focused)}
      onChoose={chooseNode}
      showTitle={!compact}
    />
  );
  return (
    <div>
      <header className="border-ink/10 flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div
          data-guide="sect.path-choice"
          className="flex flex-wrap gap-4"
          aria-label="流派"
        >
          {definition.paths.map((entry) => (
            <button
              type="button"
              key={entry.id}
              disabled={pending}
              aria-pressed={entry.id === pathId}
              className="text-ink-secondary hover:text-ink aria-pressed:border-crimson/60 aria-pressed:text-crimson focus-visible:outline-crimson/60 min-h-11 cursor-pointer border-b-2 border-transparent px-1 py-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
              onClick={() => {
                if (entry.id !== pathId) {
                  if (dirty) setLeaving(entry.id);
                  else leave(entry.id);
                }
              }}
            >
              {entry.name}
              {entry.id === progress.activePathId ? (
                <small className="text-crimson/80 ml-1.5 text-xs">当前</small>
              ) : null}
            </button>
          ))}
        </div>
        <Button
          disabled={pending}
          onClick={() => {
            if (dirty) setLeaving('exit');
            else onExit();
          }}
        >
          返回
        </Button>
      </header>
      <p className="text-ink-secondary mt-3 text-sm leading-7">
        {path.description}
      </p>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] md:gap-6">
        <div>
          <div className="relative mx-auto my-4 w-full max-w-90">
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox="0 0 300 616"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {connections.map(({ from, to }) => {
                const active = nodes.includes(from.id) && nodes.includes(to.id);
                const x1 = (from.slot - 0.5) * 100;
                const x2 = (to.slot - 0.5) * 100;
                const middle = from.layer * 88;
                return (
                  <path
                    key={`${from.id}:${to.id}`}
                    className={
                      active ? 'stroke-crimson/70' : 'stroke-crimson/30'
                    }
                    strokeWidth={active ? 2 : 1.5}
                    fill="none"
                    strokeLinejoin="round"
                    data-active={active}
                    d={`M ${x1} ${middle - 12} V ${middle} H ${x2} V ${middle + 12}`}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}
            </svg>
            {MERIDIAN_LEVELS.map((_, index) => (
              <div key={index} className="flex h-22 items-center">
                <div className="grid w-full grid-cols-3 place-items-center">
                  {path.nodes
                    .filter((node) => node.layer === index + 1)
                    .sort((a, b) => a.slot - b.slot)
                    .map((node) => {
                      const selected = node.automatic
                        ? learnedRewards.has(node.id)
                        : nodes.includes(node.id);
                      const changed =
                        !node.automatic &&
                        selected !== original.includes(node.id);
                      const reachable =
                        node.automatic ||
                        canSelectMeridianNode(path, nodes, node);
                      const available =
                        !node.automatic &&
                        !selected &&
                        reachable &&
                        node.layer <= progress.meridianDepth &&
                        !selectedByLayer[index];
                      return (
                        <button
                          type="button"
                          key={node.id}
                          className={[
                            'bg-paper hover:border-ink/40 focus-visible:outline-crimson/60 relative z-1 flex h-16 w-16 cursor-pointer items-center justify-center border text-center text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 motion-reduce:transition-none sm:text-sm',
                            node.automatic ? 'rounded-full' : '',
                            selected
                              ? 'border-crimson/65 bg-paper-2 text-crimson ring-crimson/10 ring-2'
                              : available
                                ? 'border-crimson/35 text-ink ring-crimson/10 ring-2'
                                : !reachable ||
                                    node.layer > progress.meridianDepth
                                  ? 'border-ink/10 text-ink/35'
                                  : 'border-ink/25 text-ink-secondary',
                            focused.id === node.id
                              ? 'outline-ink/25 outline outline-offset-3'
                              : '',
                          ].join(' ')}
                          data-selected={selected}
                          data-reachable={reachable}
                          aria-label={`第${node.layer}层 ${node.name}${selected ? ' 已选择' : ''}${node.layer > progress.meridianDepth ? ' 未解锁' : ''}${changed ? ' 待保存' : ''}`}
                          onClick={() => {
                            setFocusedId(node.id);
                            setDetailOpen(true);
                          }}
                        >
                          {node.name}
                          {changed ? (
                            <span
                              aria-hidden="true"
                              className="bg-crimson border-paper absolute -top-1 -right-1 h-2 w-2 rounded-full border"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
          {progress.meridianDepth < 7 ? (
            <div className="text-ink-secondary flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                下一层 · 人物
                {
                  getLevelRealmStage(
                    MERIDIAN_LEVELS[Number(progress.meridianDepth)],
                  ).label
                }
              </span>
              <Button
                disabled={locked || dirty}
                onClick={() => setUnlock(true)}
              >
                解锁第{progress.meridianDepth + 1}层
              </Button>
            </div>
          ) : null}
        </div>
        {!compact ? (
          <aside className="md:border-ink/10 min-w-0 pt-6 md:border-l md:pl-6 [&_h3]:text-base [&_h3]:font-medium">
            {details}
          </aside>
        ) : null}
      </div>
      <footer className="border-ink/10 mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <p
          className={
            saveProblem
              ? 'text-crimson'
              : 'text-ink-secondary text-xs leading-relaxed'
          }
          role="status"
        >
          {saveProblem ??
            (dirty
              ? '有未保存修改'
              : nodes.length < progress.meridianDepth
                ? '已解锁层仍有空位，可继续选择节点。'
                : '方案已保存')}
        </p>
        <div className="ml-auto flex flex-wrap gap-2">
          {dirty ? (
            <>
              <Button
                type="button"
                variant="secondary"
                className="focus-visible:outline-crimson/60 min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none"
                disabled={pending}
                onClick={() => setDraft(null)}
              >
                放弃修改
              </Button>
              <Button
                type="button"
                variant="primary"
                className="focus-visible:outline-crimson/60 min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none"
                disabled={locked || !!saveProblem}
                loading={pending}
                loadingLabel="保存中……"
                onClick={async () => {
                  if (await act(save)) setDraft(null);
                }}
              >
                保存方案
              </Button>
            </>
          ) : pathId !== progress.activePathId ? (
            <Button
              type="button"
              variant="primary"
              className="focus-visible:outline-crimson/60 min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none"
              disabled={locked}
              loading={pending}
              loadingLabel="启用中……"
              onClick={() => void act(activate)}
            >
              启用此流派
            </Button>
          ) : null}
        </div>
      </footer>
      <Drawer.Root
        open={compact && detailOpen && !confirmingLeave && !unlock}
        onOpenChange={(open) => {
          if (!open) setDetailOpen(false);
        }}
      >
        <Drawer.Surface size="sm" title={focused.name}>
          <div className="text-sm">{details}</div>
        </Drawer.Surface>
      </Drawer.Root>
      <AlertDialog.Root
        open={unlock && !confirmingLeave}
        busy={pending}
        onOpenChange={(open) => {
          if (!open) setUnlock(false);
        }}
      >
        <AlertDialog.Surface
          title={`解锁第${progress.meridianDepth + 1}层`}
          footer={
            <DialogActions>
              <DialogDismiss>取消</DialogDismiss>
              <Button
                variant="primary"
                loading={pending}
                disabled={progress.meridianDepth >= 7 || !!unlockProblem}
                onClick={async () => {
                  if (await act(unlockAction)) setUnlock(false);
                }}
              >
                确认解锁
              </Button>
            </DialogActions>
          }
        >
          {progress.meridianDepth < 7 ? (
            <div className="space-y-4 text-sm">
              <p>两流派共用，只支付一次。</p>
              <CostText cost={meridianUnlockCost(progress.meridianDepth + 1)} />
              {unlockProblem ? <p role="alert">{unlockProblem}</p> : null}
            </div>
          ) : null}
        </AlertDialog.Surface>
      </AlertDialog.Root>
      <AlertDialog.Root
        open={confirmingLeave}
        onOpenChange={(open) => {
          if (open) return;
          setLeaving(undefined);
          if (blocker.state === 'blocked') blocker.reset();
        }}
      >
        <AlertDialog.Surface
          title="有未保存的经脉修改"
          description="离开会丢失本次修改。可先返回保存方案。"
          footer={
            <DialogActions>
              <DialogDismiss>继续编辑</DialogDismiss>
              <Button
                variant="primary"
                onClick={() => {
                  if (blocker.state === 'blocked') blocker.proceed();
                  else if (leaving) leave(leaving);
                }}
              >
                放弃修改
              </Button>
            </DialogActions>
          }
        />
      </AlertDialog.Root>
    </div>
  );
}

function NodeDetails({
  node,
  selected,
  depth,
  characterLevel,
  pathName,
  terminalRewardsOnSelection,
  skillNames,
  skillDetails,
  locked,
  reachable,
  onChoose,
  showTitle,
}: {
  node: MeridianNodeDefV6;
  selected: boolean;
  depth: number;
  characterLevel: number;
  pathName: string;
  terminalRewardsOnSelection: boolean;
  skillNames: Map<string, string>;
  skillDetails: Map<string, { id: string; name: string; description: string }>;
  locked: boolean;
  reachable: boolean;
  onChoose: () => void;
  showTitle: boolean;
}) {
  const relatedSkills = [
    ...new Set([
      ...(node.grantSkills ?? []).map((skill) => skill.definition.id),
      ...(node.patches ?? []).map((patch) => patch.skillId),
    ]),
  ].flatMap((id) => {
    const skill = skillDetails.get(id);
    if (!skill || skill.description.trim() === node.description.trim()) return [];
    return [skill];
  });
  const revoked = (node.revokeSkillIds ?? [])
    .map((id) => skillNames.get(id))
    .filter((name): name is string => !!name);
  const unavailable = node.layer > depth;
  return (
    <>
      <p className="text-ink-secondary mb-3 text-xs">
        {pathName} · 第{layerNames[node.layer - 1]}层
      </p>
      {showTitle ? <h3>{node.name}</h3> : null}
      <p className="text-ink-secondary mt-3 mb-5 leading-7 whitespace-pre-line">
        <SkillDescription text={node.description} />
      </p>
      <div className="border-ink/10 mb-5 space-y-3 border-t pt-4">
        {relatedSkills.map((skill) => (
          <div key={skill.id}>
            <p className="font-medium">{skill.name}</p>
            <p className="text-ink-secondary leading-7 whitespace-pre-line">
              <SkillDescription text={skill.description} />
            </p>
          </div>
        ))}
        {revoked.length ? <p>收回{revoked.join('、')}</p> : null}
        {unavailable ? (
          <>
            <p className="text-ink-secondary text-xs leading-relaxed">
              解锁条件
            </p>
            <p>
              人物达到
              {getLevelRealmStage(MERIDIAN_LEVELS[node.layer - 1]).label}
              ，逐层解锁。
            </p>
          </>
        ) : (
          <>
            {node.panel?.filter((panel) => !panel.sourceFact).map((panel, index) => {
              const value = panel.perCharacterLevel
                ? levelPanelValue(panel.attr, panel.value, characterLevel)
                : panel.value;
              return (
                <p key={index}>
                  {SECT_PANEL_LABELS[panel.attr] ?? panel.attr}{' '}
                  {panel.mode === 'multiply'
                    ? `${value >= 1 ? '+' : ''}${formatRatioPercent(value - 1)}`
                    : `${value >= 0 ? '+' : ''}${value}`}
                </p>
              );
            })}
            <p className="text-ink-secondary text-xs leading-relaxed">
              {node.automatic
                ? terminalRewardsOnSelection
                  ? '选中中央终点后自动获得。'
                  : '本层解锁后自动获得。'
                : selected
                  ? '当前方案已选择此节点。'
                  : '选择后替换本层原节点。'}
            </p>
          </>
        )}
      </div>
      <Button
        type="button"
        variant={selected ? 'secondary' : 'primary'}
        className="focus-visible:outline-crimson/60 min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none"
        disabled={locked || unavailable || node.automatic || !reachable}
        onClick={onChoose}
      >
        {unavailable
          ? '尚未解锁'
          : node.automatic
            ? selected ? '已自动获得' : '等待选中终点'
            : selected
              ? '取消选择'
              : '选择此节点'}
      </Button>
    </>
  );
}
