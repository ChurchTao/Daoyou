import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  Dialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Drawer } from '@app/components/design-system/drawer';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import { useCultivatorProgress } from '@app/lib/resources/player';
import type { AttributePreviewData } from '@daoyou/contracts/character/attributes';
import { ATTRIBUTE_RESET_TALISMAN_NAME } from '@daoyou/game-content/consumables';
import type { Attributes } from '@daoyou/game-domain/character';
import { CHARACTER_ATTRIBUTE_LABELS } from '@daoyou/game-domain/character';
import type { CharacterPanelV1 } from '@daoyou/game-domain/combat';
import {
  CHARACTER_PANEL_LABELS,
  formatCharacterAttributeValue,
} from '@daoyou/game-rules/character/display';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  canSubmitAttributeAllocation,
  createEmptyAttributeDraft,
  sumAttributeDraft,
  updateAttributeDraftPoints,
} from './attributeAllocationControlLogic';
import { AttributePlansDrawer } from './AttributePlansDrawer';
import { AttributePointInput } from './AttributePointInput';
import { CharacterSheetRow } from './CharacterSheetRow';
import type { CultivatorDisplayProjection } from './useCultivatorDisplayProjection';

const primaryKeys = Object.keys(
  CHARACTER_ATTRIBUTE_LABELS,
) as (keyof Attributes)[];
const mainStats: (keyof CharacterPanelV1)[] = [
  'physicalAtk',
  'magicAtk',
  'physicalDef',
  'magicDef',
  'speed',
];
const groups: { label: string; keys: (keyof CharacterPanelV1)[] }[] = [
  { label: '生存与攻防', keys: ['maxHp', 'maxMp', ...mainStats] },
  {
    label: '命中与辅助',
    keys: ['hit', 'dodge', 'healPower', 'sealHit', 'sealResist'],
  },
  {
    label: '暴击与狂暴',
    keys: ['critRate', 'spellCritRate', 'physicalFuryRate'],
  },
];
const attributeHelp: Record<keyof Attributes, string> = {
  vitality: '增加气血上限，并提供少量法术防御、速度与治疗强度。',
  strength: '增加物理攻击，并提供少量法术防御与速度。',
  spirit: '增加法术攻击、法力上限，并提供少量法术防御与封印命中。',
  endurance: '增加物理防御，并提供少量法术防御与速度。',
  speed: '增加速度、命中与躲避。',
  willpower: '增加法术防御、法力上限、治疗强度与封印抵抗。',
};

export function CultivatorStatsPanel({
  projection,
  profileVersion,
}: {
  projection: CultivatorDisplayProjection;
  profileVersion: number;
}) {
  const { cultivator, display } = projection;
  const progress = useCultivatorProgress();
  const { mutate } = useResourceMutation();
  const [confirmationDialog] = useState(() =>
    AlertDialog.createHandle<ReactNode>(),
  );
  const { add: addToast } = Toast.useToastManager();
  const [params] = useSearchParams();
  const [editing, setEditing] = useState(params.get('allocate') === '1');
  const [editingVersion, setEditingVersion] = useState(profileVersion);
  const [plansOpen, setPlansOpen] = useState(false);
  const [attributeDraft, setAttributeDraft] = useState<Attributes>(
    createEmptyAttributeDraft,
  );
  const [isAllocatingAttributes, setIsAllocatingAttributes] = useState(false);
  const [isResettingAttributes, setIsResettingAttributes] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [drawer, setDrawer] = useState<'stats' | 'help' | null>(null);
  const busy = useRef(false);
  const unallocatedAttributePoints =
    cultivator.unallocated_attribute_points ?? 0;
  const spent = sumAttributeDraft(attributeDraft);
  const remaining = unallocatedAttributePoints - spent;
  const disabled =
    isAllocatingAttributes || isResettingAttributes || confirming;
  const staleDraft = editing && spent > 0 && editingVersion !== profileVersion;
  const requestKey = JSON.stringify({
    attribute_model_version: 2,
    ...attributeDraft,
  });
  const [previewResult, setPreviewResult] = useState<{
    key: string;
    basis: unknown;
    data?: AttributePreviewData;
    error?: string;
  } | null>(null);
  const basis = display.attrs;
  // A changed draft or resource baseline immediately hides the old preview.
  const preview =
    spent > 0 &&
    editing &&
    !staleDraft &&
    previewResult?.key === requestKey &&
    previewResult.basis === basis
      ? previewResult
      : null;
  useEffect(() => {
    if (!editing || staleDraft || spent === 0) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const response = await apiFetch(
            '/api/cultivator/attributes/preview',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: requestKey,
              signal: controller.signal,
            },
          );
          const result = await response.json();
          if (!response.ok) throw new Error(result.error ?? '属性预览失败');
          if (!controller.signal.aborted)
            setPreviewResult({ key: requestKey, basis, data: result.data });
        } catch (error) {
          if (!controller.signal.aborted)
            setPreviewResult({
              key: requestKey,
              basis,
              error: error instanceof Error ? error.message : '属性预览失败',
            });
        }
      })();
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [editing, spent, requestKey, basis, staleDraft]);

  const renderStat = (key: keyof CharacterPanelV1) => {
    const current = preview?.data?.current[key] ?? display.attrs[key];
    const next = preview?.data?.preview[key];
    return (
      <CharacterSheetRow
        key={key}
        label={CHARACTER_PANEL_LABELS[key]}
        className="grid-cols-[auto_minmax(0,1fr)] py-1.5 [&_dd]:text-right"
      >
        <span className="font-mono">
          {formatCharacterAttributeValue(key, current)}
          {next !== undefined && next !== current ? (
            <span className="text-teal">
              {' '}
              → {formatCharacterAttributeValue(key, next)}
            </span>
          ) : null}
        </span>
      </CharacterSheetRow>
    );
  };
  const handleAllocateAttributes = async () => {
    if (busy.current || staleDraft || !cultivator.id) return;
    if (
      !canSubmitAttributeAllocation({
        draft: attributeDraft,
        unallocatedPoints: unallocatedAttributePoints,
        loading: isAllocatingAttributes,
      })
    ) {
      return;
    }

    try {
      busy.current = true;
      setIsAllocatingAttributes(true);
      await mutate(
        apiFetch('/api/cultivator/attributes/allocate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attribute_model_version: 2,
            ...attributeDraft,
            attributeBasis: {
              cultivatorId: cultivator.id,
              profileVersion: editingVersion,
            },
          }),
        }),
      );
      setAttributeDraft(createEmptyAttributeDraft());
      setConfirming(false);
      setEditing(false);
      addToast({ title: '根基属性已分配', type: 'success' });
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '属性分配失败',
        type: 'danger',
      });
    } finally {
      busy.current = false;
      setIsAllocatingAttributes(false);
    }
  };

  const handleResetAttributes = async () => {
    if (busy.current || !cultivator.id) return;

    try {
      busy.current = true;
      setIsResettingAttributes(true);
      const result = await mutate<{
        refunded_attribute_points: number;
        consumed_talisman_name: string;
      }>(
        apiFetch('/api/cultivator/attributes/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attributeBasis: { cultivatorId: cultivator.id, profileVersion },
          }),
        }),
      );
      setAttributeDraft(createEmptyAttributeDraft());
      setEditing(false);
      addToast({
        title: `已启封${result.consumed_talisman_name}，返还 ${result.refunded_attribute_points} 点可分配属性点`,
        type: 'success',
      });
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '属性重置失败',
        type: 'danger',
      });
    } finally {
      busy.current = false;
      setIsResettingAttributes(false);
    }
  };

  const openResetConfirm = () => {
    confirmationDialog.openWithPayload(
      <AlertDialog.Surface
        title={`启封${ATTRIBUTE_RESET_TALISMAN_NAME}`}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'再想想'}
            </AlertDialog.Close>
            <DialogSubmit
              action={handleResetAttributes}
              onComplete={() => confirmationDialog.close()}
              loadingLabel={'重置中……'}
            >
              {'确认重置'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <div className="space-y-2 py-2 text-center text-sm leading-7">
            <p>
              将消耗 1 张{ATTRIBUTE_RESET_TALISMAN_NAME}
              ，当前方案六维回到境界自然成长值。
            </p>
            <p className="text-ink-secondary">
              已投入的自由属性会返还为未分配属性点。
            </p>
          </div>
        }
      </AlertDialog.Surface>,
    );
  };

  return (
    <>
      <div className="space-y-5">
        <div className="border-ink/15 grid gap-5 border-t pt-4 md:grid-cols-2 md:gap-8">
          <section data-guide="cultivator.stats" className="min-w-0">
            <div className="mb-2 flex min-h-8 items-center justify-between">
              <h3 className="text-sm font-semibold">战斗属性</h3>
              <Button className="text-sm" onClick={() => setDrawer('stats')}>
                更多属性
              </Button>
            </div>
            <dl>{mainStats.map(renderStat)}</dl>
            {editing && spent > 0 && !staleDraft ? (
              <div
                className="mt-2 hidden space-y-2 text-sm md:block"
                aria-live="polite"
              >
                {preview?.error ? (
                  <p className="text-crimson">{preview.error}</p>
                ) : !preview?.data ? (
                  <p className="text-ink-secondary">正在推演属性……</p>
                ) : (
                  <>
                    <p className="text-teal">加点预览</p>
                    <dl>{(['maxHp', 'maxMp'] as const).map(renderStat)}</dl>
                  </>
                )}
              </div>
            ) : null}
          </section>
          <section data-guide="cultivator.attributes" className="min-w-0">
            <div className="mb-2 flex min-h-8 items-center justify-between">
              <h3 className="text-sm font-semibold">六维根基</h3>
              <Button className="text-sm" onClick={() => setDrawer('help')}>
                属性说明
              </Button>
            </div>
            <dl>
              {primaryKeys.map((key) => (
                <CharacterSheetRow
                  key={key}
                  label={CHARACTER_ATTRIBUTE_LABELS[key]}
                  className="grid-cols-[auto_minmax(0,1fr)] items-center py-1.5"
                >
                  <div className="flex flex-wrap items-center justify-end gap-2 font-mono">
                    <span className="min-w-0 text-right">
                      {cultivator.attributes[key]}
                      {display.effectiveAttributes[key] !==
                      cultivator.attributes[key] ? (
                        <>
                          <span className="text-teal">
                            {' '}
                            {display.effectiveAttributes[key] >
                            cultivator.attributes[key]
                              ? '+'
                              : ''}
                            {display.effectiveAttributes[key] -
                              cultivator.attributes[key]}
                          </span>
                          <span className="text-ink-secondary"> = </span>
                          {display.effectiveAttributes[key]}
                        </>
                      ) : null}
                    </span>
                    {editing ? (
                      <AttributePointInput
                        label={CHARACTER_ATTRIBUTE_LABELS[key]}
                        points={attributeDraft[key]}
                        remaining={remaining}
                        disabled={disabled || staleDraft}
                        onChange={(update) => {
                          if (spent === 0) setEditingVersion(profileVersion);
                          setAttributeDraft((previous) =>
                            updateAttributeDraftPoints(
                              previous,
                              key,
                              unallocatedAttributePoints,
                              update,
                            ),
                          );
                        }}
                      />
                    ) : null}
                  </div>
                </CharacterSheetRow>
              ))}
            </dl>
            {editing && spent > 0 && !staleDraft ? (
              <div
                className="mt-3 space-y-2 text-sm md:hidden"
                aria-live="polite"
              >
                {preview?.error ? (
                  <p className="text-crimson">{preview.error}</p>
                ) : !preview?.data ? (
                  <p className="text-ink-secondary">正在推演属性……</p>
                ) : (
                  <>
                    <p className="text-teal">加点预览</p>
                    <dl>
                      {groups
                        .flatMap((group) => group.keys)
                        .filter(
                          (key) =>
                            preview.data!.current[key] !==
                            preview.data!.preview[key],
                        )
                        .map(renderStat)}
                    </dl>
                  </>
                )}
              </div>
            ) : null}
            <div
              data-guide="cultivator.allocation"
              className="mt-2 flex flex-wrap items-center justify-between gap-3 pt-3 text-sm"
            >
              <span className="text-ink-secondary" aria-live="polite">
                {editing ? '剩余' : '可分配'}{' '}
                <span className="font-mono">
                  {editing ? remaining : unallocatedAttributePoints}
                </span>{' '}
                点
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => setPlansOpen(true)}
                >
                  加点方案
                </Button>
                {editing ? (
                  <>
                    <Button
                      disabled={disabled}
                      onClick={() => {
                        setAttributeDraft(createEmptyAttributeDraft());
                        setEditing(false);
                      }}
                    >
                      取消
                    </Button>
                    <Button
                      disabled={
                        disabled ||
                        staleDraft ||
                        spent === 0 ||
                        spent > unallocatedAttributePoints
                      }
                      onClick={() => setConfirming(true)}
                    >
                      确认分配
                    </Button>
                  </>
                ) : (
                  <Button
                    onClick={() => {
                      setEditingVersion(profileVersion);
                      setEditing(true);
                    }}
                  >
                    分配
                  </Button>
                )}
              </div>
            </div>
            {staleDraft ? (
              <p className="text-crimson mt-2 text-sm">
                角色属性已变化，请取消后重新分配。
              </p>
            ) : null}
            {editing ? (
              <div className="mt-3 text-right">
                <Button
                  className="text-sm"
                  disabled={disabled}
                  onClick={openResetConfirm}
                >
                  重置属性点
                </Button>
              </div>
            ) : null}
          </section>
        </div>
        {progress.error ? (
          <ContentState kind="error">{progress.error}</ContentState>
        ) : progress.data ? (
          <div className="pt-2 text-sm">
            <div className="mb-2 flex justify-between gap-3">
              <span className="text-ink-secondary">修为</span>
              <span className="font-mono">
                {progress.data.cultivation_exp} / {progress.data.exp_cap}
              </span>
            </div>
            <div className="bg-battle-faint h-1.5 overflow-hidden rounded-full">
              <div
                className="bg-ink h-full"
                style={{
                  width: `${Math.max(0, Math.min(100, (progress.data.cultivation_exp / Math.max(1, progress.data.exp_cap)) * 100))}%`,
                }}
              />
            </div>
          </div>
        ) : (
          <p className="text-ink-secondary text-sm">正在读取修为……</p>
        )}
        <Drawer.Root
          open={drawer !== null}
          onOpenChange={(open) => {
            if (!open) (() => setDrawer(null))();
          }}
        >
          <Drawer.Surface
            title={drawer === 'help' ? '六维根基' : '全部战斗属性'}
            size="md"
          >
            {drawer === 'help' ? (
              <dl className="space-y-4 text-sm">
                {primaryKeys.map((key) => (
                  <div key={key}>
                    <dt className="mb-1 font-semibold">
                      {CHARACTER_ATTRIBUTE_LABELS[key]}
                    </dt>
                    <dd className="text-ink-secondary leading-6">
                      {attributeHelp[key]}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <div className="space-y-5">
                {groups.map((group) => (
                  <section key={group.label}>
                    <h3 className="mb-1 text-sm font-semibold">
                      {group.label}
                    </h3>
                    <dl>{group.keys.map(renderStat)}</dl>
                  </section>
                ))}
              </div>
            )}
          </Drawer.Surface>
        </Drawer.Root>
        {plansOpen ? (
          <AttributePlansDrawer
            profileVersion={profileVersion}
            onClose={() => setPlansOpen(false)}
          />
        ) : null}
        <Dialog.Root
          open={confirming}
          onOpenChange={(open) => {
            if (!open)
              (() => {
                if (!busy.current) setConfirming(false);
              })();
          }}
        >
          <Dialog.Surface
            title="确认分配根基"
            footer={
              <div className="flex justify-end gap-3">
                <Button
                  disabled={isAllocatingAttributes}
                  onClick={() => setConfirming(false)}
                >
                  返回调整
                </Button>
                <Button
                  disabled={staleDraft}
                  loading={isAllocatingAttributes}
                  onClick={() => void handleAllocateAttributes()}
                >
                  确认分配
                </Button>
              </div>
            }
          >
            <p className="text-sm">
              本次消耗 <span className="font-mono">{spent}</span>{' '}
              点。确认后如需重新分配，需消耗{ATTRIBUTE_RESET_TALISMAN_NAME}。
            </p>
            <dl className="mt-3 space-y-2 text-sm">
              {(Object.keys(CHARACTER_ATTRIBUTE_LABELS) as (keyof Attributes)[])
                .filter((key) => attributeDraft[key] > 0)
                .map((key) => (
                  <div key={key} className="flex justify-between gap-3">
                    <dt>{CHARACTER_ATTRIBUTE_LABELS[key]}</dt>
                    <dd className="font-mono">
                      {cultivator.attributes[key]} →{' '}
                      <span className="text-teal">
                        {cultivator.attributes[key] + attributeDraft[key]}
                      </span>
                    </dd>
                  </div>
                ))}
            </dl>
          </Dialog.Surface>
        </Dialog.Root>
      </div>
      <AlertDialog.Root handle={confirmationDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
