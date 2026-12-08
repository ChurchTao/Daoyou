import { Card } from '@app/components/design-system/card';
import { Notice } from '@app/components/design-system/notice';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Toast } from '@app/components/design-system/toast';
import { Button, ButtonLink } from '@app/components/design-system/button';
import { apiFetch } from '@app/lib/api/fetch';
import {
  GameSceneFrame,
  GameSceneLoading,
  GameSceneSection,
} from '@app/components/game-shell';
import { InkBadge } from '@app/components/ui';
import { useResourceMutation } from '@app/lib/resources/mutations';
import { usePlayerSession } from '@app/lib/resources/player';
import { CHEAT_HEAVEN_TALISMAN_NAME } from '@daoyou/game-content/consumables';
import type { SectTransferPreviewData } from '@daoyou/contracts/sect';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { SECT_RANK_LABELS } from '@daoyou/game-rules/sect-organization';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

async function fetchPreview(targetSectId: string, reversePaths: boolean) {
  const query = new URLSearchParams({
    targetSectId,
    reversePaths: String(reversePaths),
  });
  const response = await apiFetch(
    `/api/sects/current/transfer/preview?${query}`,
  );
  const json = (await response.json()) as
    | { success: true; data: SectTransferPreviewData }
    | { success: false; error: string };
  if (!response.ok || !json.success)
    throw new Error('error' in json ? json.error : '转宗预览读取失败');
  return json.data;
}

export default function SectTransferPage() {
  const session = usePlayerSession();
  const currentSectId = session.data?.activeCultivator?.sectId;
  const targets = useMemo(
    () =>
      Object.values(COMBAT_V6_SECT_DEFINITIONS).filter(
        (definition) => definition.id !== currentSectId,
      ),
    [currentSectId],
  );
  const [targetSectId, setTargetSectId] = useState('');
  const [reversePaths, setReversePaths] = useState(false);
  const [preview, setPreview] = useState<SectTransferPreviewData>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const previewRequestRef = useRef(0);
  const { mutate } = useResourceMutation();
  const [confirmationDialog] = useState(() =>
    AlertDialog.createHandle<ReactNode>(),
  );
  const { add: addToast } = Toast.useToastManager();
  const navigate = useNavigate();

  const loadPreview = async (
    nextTargetSectId: string,
    nextReverse: boolean,
  ) => {
    const request = previewRequestRef.current + 1;
    previewRequestRef.current = request;
    setLoading(true);
    setPreview(undefined);
    setError(undefined);
    await fetchPreview(nextTargetSectId, nextReverse)
      .then((data) => {
        if (previewRequestRef.current === request) setPreview(data);
      })
      .catch((reason) => {
        if (previewRequestRef.current === request)
          setError(reason instanceof Error ? reason.message : '转宗预览失败');
      })
      .finally(() => {
        if (previewRequestRef.current === request) setLoading(false);
      });
  };

  if (session.loading)
    return (
      <>
        <GameSceneLoading message="正在读取宗门信息……" />
        <AlertDialog.Root handle={confirmationDialog}>
          {({ payload }) => payload}
        </AlertDialog.Root>
      </>
    );
  if (!currentSectId)
    return (
      <>
        <GameSceneFrame
          title="欺天台 · 转宗"
          description="尚未拜入宗门，暂时不能使用欺天符。"
        >
          <ButtonLink href="/game/sect/onboarding">前往诸宗山门</ButtonLink>
        </GameSceneFrame>
        <AlertDialog.Root handle={confirmationDialog}>
          {({ payload }) => payload}
        </AlertDialog.Root>
      </>
    );

  const transfer = async () => {
    if (!preview?.talisman.id || transferring) return;
    setTransferring(true);
    try {
      await mutate(
        apiFetch('/api/sects/current/transfer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': crypto.randomUUID(),
          },
          body: JSON.stringify({
            targetSectId,
            reversePaths,
            consumableId: preview.talisman.id,
          }),
        }),
      );
      addToast({
        title: `转宗成功，你现在已加入${preview.target.name}`,
        type: 'success',
      });
      navigate('/game/sect', { replace: true });
    } catch (reason) {
      addToast({
        title: reason instanceof Error ? reason.message : '转宗失败',
        type: 'danger',
      });
    } finally {
      setTransferring(false);
    }
  };

  const confirmTransfer = () => {
    if (!preview) return;
    confirmationDialog.openWithPayload(
      <AlertDialog.Surface
        title={`启封${CHEAT_HEAVEN_TALISMAN_NAME}`}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'再想想'}
            </AlertDialog.Close>
            <DialogSubmit
              action={transfer}
              onComplete={() => confirmationDialog.close()}
              loadingLabel={'正在完成转宗……'}
            >
              {'确认转入新宗门'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <div className="space-y-3 py-2 text-sm leading-7">
            <p className="text-center">
              确认使用<strong>{CHEAT_HEAVEN_TALISMAN_NAME}</strong>，从
              <strong>{preview.source.name}</strong>转入
              <strong>{preview.target.name}</strong>？
            </p>
            <p className="text-ink-secondary text-center">
              心法等级、经脉共用深度、弟子身份和贡献都会保留。转入新宗门后，需要重新选择流派节点，神通随心法与经脉自动解锁；原宗门职务不会保留。
            </p>
            {preview.activeTaskCount > 0 && (
              <p className="text-crimson text-center">
                {preview.activeTaskCount}
                项进行中的宗门任务将自动放弃，请确认没有遗漏。
              </p>
            )}
          </div>
        }
      </AlertDialog.Surface>,
    );
  };

  return (
    <>
      <GameSceneFrame
        title="欺天台 · 转宗"
        description="欺天符可以让你无损转入另一个宗门。请先查看转宗后的变化，确认成功后才会消耗符箓。"
      >
        <GameSceneSection title="选择目标宗门">
          <div className="grid gap-3 md:grid-cols-2">
            {targets.map((sect) => (
              <Card key={sect.id} className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <strong>{sect.name}</strong>
                  {sect.id === 'xiaoyue' && (
                    <InkBadge tone="accent">新宗门</InkBadge>
                  )}
                </div>
                <p className="text-ink-secondary text-sm leading-6">
                  {sect.paths.map((path) => path.name).join(' · ')}
                </p>
                <Button
                  variant={targetSectId === sect.id ? 'primary' : 'secondary'}
                  onClick={() => {
                    setTargetSectId(sect.id);
                    setReversePaths(false);
                    void loadPreview(sect.id, false);
                  }}
                >
                  {targetSectId === sect.id ? '已选择' : '选择此宗'}
                </Button>
              </Card>
            ))}
          </div>
        </GameSceneSection>

        {loading && <GameSceneLoading message="正在计算转宗后的保留内容……" />}
        {error && <Notice tone="danger">{error}</Notice>}
        {preview && !loading && (
          <>
            <GameSceneSection title="转宗后的变化">
              <div className="grid gap-3 sm:grid-cols-3">
                <Card>
                  <p className="text-ink-secondary text-xs">弟子身份</p>
                  <p className="mt-2 font-semibold">
                    {SECT_RANK_LABELS[preview.discipleRank]}
                  </p>
                </Card>
                <Card>
                  <p className="text-ink-secondary text-xs">当前贡献</p>
                  <p className="mt-2 font-semibold">
                    {preview.contribution.toLocaleString('zh-CN')}
                  </p>
                </Card>
                <Card>
                  <p className="text-ink-secondary text-xs">历史总贡献</p>
                  <p className="mt-2 font-semibold">
                    {preview.lifetimeContribution.toLocaleString('zh-CN')}
                  </p>
                </Card>
              </div>
            </GameSceneSection>

            <GameSceneSection title="心法等级保留">
              <div className="space-y-2 text-sm">
                {preview.methodMappings.map((mapping) => (
                  <div
                    key={mapping.sourceMethodId}
                    className="border-ink/10 grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-b py-2"
                  >
                    <span>{mapping.sourceMethodName}</span>
                    <span className="text-ink-secondary">
                      Lv.{mapping.level} →
                    </span>
                    <span className="text-right">
                      {mapping.targetMethodName}
                    </span>
                  </div>
                ))}
              </div>
            </GameSceneSection>

            <GameSceneSection
              title="流派进度保留"
              actions={
                <Button
                  variant="secondary"
                  onClick={() => {
                    const next = !reversePaths;
                    setReversePaths(next);
                    void loadPreview(targetSectId, next);
                  }}
                >
                  交换两条流派对应
                </Button>
              }
            >
              <p className="text-ink-secondary mb-3 text-sm leading-6">
                默认按顺序对应两条流派；如果想交换对应关系，可点击右上角按钮查看另一种结果。
              </p>
              <div className="space-y-3">
                {preview.pathMappings.map((mapping) => (
                  <Card key={mapping.sourcePathId}>
                    <p>
                      {mapping.sourcePathName} → {mapping.targetPathName}
                    </p>
                    <p className="text-ink-secondary mt-1 text-sm">
                      转宗后保留已解锁{mapping.unlockedLayerCount}层
                      {mapping.active ? ' · 转宗后默认使用' : ''}
                    </p>
                  </Card>
                ))}
              </div>
            </GameSceneSection>

            <GameSceneSection title="落印前须知">
              <ul className="space-y-2 text-sm leading-6">
                {preview.warnings.map((warning) => (
                  <li key={warning}>· {warning}</li>
                ))}
              </ul>
              <div className="mt-5 flex justify-end">
                <Button
                  variant="primary"
                  disabled={
                    !preview.talisman.available ||
                    preview.hasClaimableTasks ||
                    transferring
                  }
                  loading={transferring}
                  loadingLabel="正在完成转宗……"
                  onClick={confirmTransfer}
                >
                  {preview.talisman.available
                    ? preview.hasClaimableTasks
                      ? '请先领取任务奖励'
                      : `使用${CHEAT_HEAVEN_TALISMAN_NAME}`
                    : `缺少${CHEAT_HEAVEN_TALISMAN_NAME}`}
                </Button>
              </div>
            </GameSceneSection>
          </>
        )}
      </GameSceneFrame>
      <AlertDialog.Root handle={confirmationDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
