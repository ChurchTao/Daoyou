import { Button, ButtonLink } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { InputField } from '@app/components/design-system/input';
import { PerformancePlayer } from '@app/components/feature/performance/PerformancePlayer';
import { GameLoadingState } from '@app/components/game-shell/GameLoadingState';

import {
  useCultivatorIdentity,
  usePlayerSession,
} from '@app/lib/resources/player';
import {
  fillStoryScript,
  storyPerformanceContext,
} from '@app/lib/story/performanceContext';
import {
  getPerformanceScript,
  listPerformanceScripts,
} from '@daoyou/game-content/performance/catalog';
import type { PerformanceContext } from '@daoyou/game-domain/performance';
import { PRODUCTION_SECT_IDS } from '@daoyou/game-rules/sect-organization/production';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

function readScript(scriptId: string, sectId?: string | null) {
  try {
    return getPerformanceScript(scriptId, sectId);
  } catch {
    return null;
  }
}

function watchContext(
  requires: string[],
  cultivator: Parameters<typeof storyPerformanceContext>[0],
  sectId?: string | null,
): PerformanceContext {
  const context = storyPerformanceContext(cultivator, sectId);
  for (const key of requires) {
    if (!context[key]?.trim()) {
      throw new Error(`这场演出还要填上「${key}」`);
    }
  }
  return context;
}

function PreviewShelf({ scriptId, note }: { scriptId: string; note?: string }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(scriptId);
  const scripts = listPerformanceScripts();

  const open = (id: string) => {
    const next = id.trim();
    if (!next) return;
    navigate(`/game/story/preview/${encodeURIComponent(next)}`);
  };

  return (
    <div className="app-safe-area-page mx-auto flex min-h-dvh w-full max-w-xl flex-col bg-paper px-6 py-8 text-ink">
      <h1 className="font-heading text-4xl">看演出</h1>
      <p className="text-ink-secondary mt-3 text-sm leading-7">
        只看这一遍，不记进度。
      </p>
      {note ? (
        <p className="text-crimson mt-4 text-sm leading-7">{note}</p>
      ) : null}
      <form
        className="mt-8 flex items-end gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          open(draft);
        }}
      >
        <div className="min-w-0 flex-1">
          <InputField
            label="演出编号"
            value={draft}
            placeholder="mountain-two-peaks"
            onValueChange={setDraft}
          />
        </div>
        <Button type="submit" variant="primary">
          去看
        </Button>
      </form>
      <ul className="mt-8 space-y-4">
        {scripts.length === 0 ? (
          <li className="text-ink-secondary text-sm leading-7">
            <ContentState kind="empty">还没有可看的演出。</ContentState>
          </li>
        ) : (
          scripts.map((script) => (
            <li key={script.id}>
              <ButtonLink
                href={`/game/story/preview/${encodeURIComponent(script.id)}`}
              >
                {script.title}
              </ButtonLink>
              <p className="mt-1 text-sm text-ink-secondary">{script.id}</p>
            </li>
          ))
        )}
      </ul>
      <ButtonLink href="/game" className="mt-10 self-start" variant="secondary">
        回洞府
      </ButtonLink>
    </div>
  );
}

export default function StoryPreviewRoute() {
  const navigate = useNavigate();
  const scriptId = useParams().scriptId ?? '';
  const profile = useCultivatorIdentity();
  const player = usePlayerSession();
  const [replay, setReplay] = useState(0);
  const [params] = useSearchParams();
  // 访宗脚本自带目的地，其余演出可在开发预览里指定宗门，无需改动角色归属。
  const destination = /^mine-gate-study-(.+)$/.exec(scriptId)?.[1];
  const previewSect = destination ?? params.get('sectId');
  const sectId = previewSect && PRODUCTION_SECT_IDS.includes(previewSect)
    ? previewSect
    : player.data?.activeCultivator?.sectId;
  const script = scriptId ? readScript(scriptId, sectId) : null;

  if (!scriptId || !script) {
    return (
      <PreviewShelf
        scriptId={scriptId}
        note={scriptId ? `没有「${scriptId}」这场演出。` : undefined}
      />
    );
  }

  if (profile.loading || player.loading) {
    return <GameLoadingState variant="fullscreen" message="正在准备演出……" />;
  }

  const cultivator = profile.data?.cultivator;
  if (profile.error || player.error || !cultivator) {
    return <PreviewShelf scriptId={scriptId} note="演出暂时没能加载。" />;
  }

  let filled: ReturnType<typeof fillStoryScript>;
  let context: PerformanceContext;
  try {
    context = watchContext(script.requires, cultivator, sectId);
    filled = fillStoryScript(script, context, sectId);
  } catch (reason) {
    return (
      <PreviewShelf
        scriptId={scriptId}
        note={reason instanceof Error ? reason.message : '这场演出读不开。'}
      />
    );
  }

  return (
    <PerformancePlayer
      key={`${filled.id}:${sectId}:${replay}`}
      script={filled}
      context={context}
      playerPortrait={
        cultivator.gender === '女'
          ? 'icon:cultivator-female-avatar'
          : 'icon:cultivator-male-avatar'
      }
      finalLabel="再看一遍"
      exitLabel="返回"
      onExit={() => navigate('/game/story/preview')}
      onFinish={() => setReplay((count) => count + 1)}
    />
  );
}
