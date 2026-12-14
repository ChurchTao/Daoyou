import { Toast } from '@app/components/design-system/toast';
import { Button } from '@app/components/design-system/button';
import { apiFetch } from '@app/lib/api/fetch';
import {
  GameSceneAsideSection,
  GameSceneFrame,
} from '@app/components/game-shell';

import { useCallback, useEffect, useState } from 'react';

const DEFAULT_GROUP_NUMBER = '1107586928';

type CommunityGroupState = {
  groupNumber?: string;
  joinHint?: string;
  error?: string;
};

export default function CommunityPage() {
  const { add: addToast } = Toast.useToastManager();
  const [groupNumber, setGroupNumber] = useState(DEFAULT_GROUP_NUMBER);
  const [joinHint, setJoinHint] = useState('请复制群号后前往 QQ 搜索并申请加群');

  const loadGroupNumber = useCallback(async () => {
    const response = await apiFetch('/api/community/qq-group');
    const data = (await response.json()) as CommunityGroupState;
    if (!response.ok) {
      throw new Error(data.error ?? '加载 QQ 群号失败');
    }
    setGroupNumber(data.groupNumber?.trim() || DEFAULT_GROUP_NUMBER);
    setJoinHint(data.joinHint?.trim() || '请复制群号后前往 QQ 搜索并申请加群');
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadGroupNumber();
      } catch (error) {
        if (!cancelled) {
          addToast({
            title: error instanceof Error ? error.message : '加载 QQ 群号失败',
            type: 'warning',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadGroupNumber, addToast]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(groupNumber);
      addToast({ title: 'QQ 群号已复制', type: 'success' });
    } catch {
      addToast({ title: '复制失败，请手动记下群号', type: 'warning' });
    }
  }, [groupNumber, addToast]);

  return (
    <GameSceneFrame
      variant="lite"
      title="玩家交流群"
      description="复制群号后，可在 QQ 搜索并申请入群。"
      aside={
        <GameSceneAsideSection
          title="入群提醒"
          className="text-sm leading-7"
          help={{
            title: '玩家交流群入群提醒',
            content: (
              <div className="space-y-2 text-sm leading-7">
                <p>复制群号后，可在 QQ 内直接搜索群号申请入群。</p>
                <p>若管理员调整官方群号，此页会同步展示最新配置。</p>
              </div>
            ),
          }}
        />
      }
    >
      <div className="space-y-4">
        <div className="border-ink/20 bg-paper mx-auto max-w-sm border border-dashed p-6 text-center">
          <p className="text-ink-secondary text-xs tracking-[0.18em]">QQ 交流群号</p>
          <p className="text-ink mt-3 text-3xl tracking-[0.22em]">{groupNumber}</p>
          <p className="text-ink-secondary mt-4 text-sm leading-7">{joinHint}</p>
        </div>

        <div className="mt-4 flex justify-center gap-3">
          <Button variant="primary" onClick={() => void handleCopy()}>
            复制群号
          </Button>
        </div>
      </div>
    </GameSceneFrame>
  );
}
