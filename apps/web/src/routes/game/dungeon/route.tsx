import { Notice } from '@app/components/design-system/notice';
import { Button } from '@app/components/design-system/button';
import { useCultivatorDisplayProjection } from '@app/components/feature/cultivator/useCultivatorDisplayProjection';
import { GameSceneLoading } from '@app/components/game-shell';
import { GameQuickDocks } from '@app/components/game-shell/GameQuickDocks';
import type { DungeonMode } from '@app/lib/hooks/dungeon/useDungeonActions';
import { useDungeonViewModel } from '@app/lib/hooks/dungeon/useDungeonViewModel';
import { isDungeonFoodWindow } from '@daoyou/game-rules/dungeon';
import { Suspense, useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { DungeonViewRenderer } from './components/DungeonViewRenderer';
import { DungeonSceneScreen } from './dungeonScene';
import { resolveDungeonSceneDescriptor } from './dungeonSceneRegistry';

const MODE_STORAGE_KEY = 'daoyou.dungeon.mode';

function readStoredMode(): DungeonMode {
  try {
    return window.localStorage.getItem(MODE_STORAGE_KEY) === 'exorcism'
      ? 'exorcism'
      : 'mystery';
  } catch {
    return 'mystery';
  }
}

function writeStoredMode(mode: DungeonMode) {
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // 读不到就回到默认，不影响玩法。
  }
}

/**
 * 副本主页面内容组件
 *
 * 重构后的设计原则：
 * 1. 单一职责：仅负责数据获取和视图渲染协调
 * 2. 状态管理：使用 ViewModel Hook 统一管理所有状态
 * 3. 视图渲染：委托给 DungeonViewRenderer 处理
 */
function DungeonContent() {
  const projection = useCultivatorDisplayProjection();
  const cultivator = projection.data?.cultivator ?? null;
  const battleEntryResources = projection.data?.display.resources;
  const isCultivatorLoading = projection.loading;
  const [searchParams, setSearchParams] = useSearchParams();
  const preSelectedNodeId = searchParams.get('nodeId');
  // 链接里的模式优先，其次是上次的选择，都没有时默认探秘。
  const [storedMode, setStoredMode] = useState(readStoredMode);
  const queryMode = searchParams.get('mode');
  const mode =
    queryMode === 'exorcism' || queryMode === 'mystery'
      ? queryMode
      : storedMode;
  const changeMode = useCallback(
    (next: DungeonMode) => {
      setStoredMode(next);
      writeStoredMode(next);
      setSearchParams(
        (current) => {
          current.set('mode', next);
          return current;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // 使用 ViewModel Hook 管理所有业务逻辑和状态
  const {
    actionDialog,
    qiDialog,
    viewState,
    processing,
    actions,
    readError,
    refreshing,
    refresh,
    dismissSettlement,
  } = useDungeonViewModel(!!cultivator, cultivator?.id, preSelectedNodeId);

  function handleSettlementConfirm() {
    if (viewState.type !== 'settlement') return;
    // 从洞府恢复的云游可能没有地图参数，以本局实际地点和玩法为准。
    const next = new URLSearchParams(searchParams);
    next.set('nodeId', viewState.mapNodeId);
    next.set('mode', viewState.exorcism ? 'exorcism' : 'mystery');
    dismissSettlement();
    setSearchParams(next, { replace: true });
  }

  // 修正加载状态：ViewModel 内部已经处理了副本状态的加载
  // 这里只需要处理用户信息的加载
  if (isCultivatorLoading && !cultivator) {
    const descriptor = resolveDungeonSceneDescriptor('loading');
    return (
      <>
        <DungeonSceneScreen descriptor={descriptor}>
          <GameSceneLoading message={descriptor.loadingMessage} />
        </DungeonSceneScreen>
        {actionDialog}
        {qiDialog}
      </>
    );
  }

  const supplyRunId =
    viewState.type === 'exorcism_supply' ? viewState.state.runId : undefined;
  const foodWindow =
    !('state' in viewState) ||
    isDungeonFoodWindow({
      mode: viewState.state.exorcism ? 'exorcism' : 'mystery',
      status: viewState.state.status,
      activeBattleId: viewState.state.activeBattleId,
    });
  const showQuickDocks =
    cultivator &&
    !readError &&
    viewState.type !== 'in_battle' &&
    viewState.type !== 'loading' &&
    viewState.type !== 'settlement';

  return (
    <>
      {showQuickDocks ? (
        <GameQuickDocks
          beast={{
            blockedReason: processing || refreshing ? '正在处理探索进度……' : undefined,
            restActivity: supplyRunId && !processing && !refreshing
              ? { kind: 'exorcism', runId: supplyRunId }
              : undefined,
            onRecovery: supplyRunId
              ? () => void actions.refreshState()
              : undefined,
          }}
          foodBlockedReason={
            processing || refreshing
              ? '正在处理探索进度……'
              : foodWindow
                ? undefined
                : '当前阶段暂不可服药。'
          }
        />
      ) : null}
      {readError ? (
        <div className="mx-auto w-full max-w-3xl p-4" role="alert">
          <Notice tone="warning">{readError}</Notice>
          <Button disabled={refreshing} onClick={() => void refresh()}>
            {refreshing ? '正在确认探索结果…' : '重新读取'}
          </Button>
        </div>
      ) : null}
      <fieldset
        className={
          viewState.type === 'in_battle' ? 'h-full min-w-0' : 'min-w-0'
        }
        disabled={!!readError || refreshing}
        inert={!!readError || refreshing}
      >
        {readError && viewState.type === 'map_selection' ? (
          <p className="p-4 text-center">探索状态暂不可用</p>
        ) : (
          <DungeonViewRenderer
            mode={mode}
            onModeChange={changeMode}
            viewState={viewState}
            cultivator={cultivator}
            displayResources={battleEntryResources}
            processing={processing}
            actions={actions}
            onSettlementConfirm={handleSettlementConfirm}
          />
        )}
      </fieldset>

      {actionDialog}
      {qiDialog}
    </>
  );
}

export default function DungeonPage() {
  const descriptor = resolveDungeonSceneDescriptor('loading');

  return (
    <Suspense
      fallback={
        <DungeonSceneScreen descriptor={descriptor}>
          <GameSceneLoading message={descriptor.loadingMessage} />
        </DungeonSceneScreen>
      }
    >
      <DungeonContent />
    </Suspense>
  );
}
