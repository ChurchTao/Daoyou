import { Button } from '@app/components/design-system/button';
import { Dialog } from '@app/components/design-system/dialog';
import { BeastIcon } from '@app/components/feature/beasts/BeastIcon';
import { BeastSkillTile } from '@app/components/feature/beasts/BeastSkillTile';
import { ImmersiveGameFrame } from '@app/components/game-shell/ImmersiveGameFrame';
import { GameIcon } from '@app/components/ui/GameIcon';
import {
  BEAST_ADVANCED_SKILL_IDS,
  BEAST_SPECIES,
} from '@daoyou/game-content/beasts';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { beastSkillPresentation } from '@daoyou/game-rules/beasts/presentation';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { FusionAttributes, FusionIdentityTag } from './FusionBeastPanel';
import { FusionInk } from './FusionInk';
import styles from './fusion-reveal.module.css';

type Parents = [SummonedBeast, SummonedBeast];

function revealOrder(beast: SummonedBeast, parents?: Parents) {
  const innate = new Set(
    BEAST_SPECIES.find((s) => s.id === beast.speciesId)?.birthSkills.core,
  );
  const kept = new Set(beast.skills);
  // 仅打乱展示顺序。是否保留和最终数量均取自服务端结果。
  const candidates = [
    ...new Set(
      parents
        ? [...parents[0].skills, ...parents[1].skills, ...beast.skills]
        : beast.skills,
    ),
  ].filter((id) => !innate.has(id));
  for (let i = candidates.length - 1; parents && i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  return [...beast.skills.filter((id) => innate.has(id)), ...candidates].map(
    (id) => ({ id, innate: innate.has(id), kept: kept.has(id) }),
  );
}

export function FusionReveal({
  beast,
  parents,
  onContinue,
  children,
}: {
  beast: SummonedBeast;
  parents?: Parents;
  onContinue: () => void;
  children: ReactNode;
}) {
  const [order] = useState(() => revealOrder(beast, parents));
  const [playing, setPlaying] = useState(
    () =>
      !!parents &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [opened, setOpened] = useState<Set<string> | 'all'>(() =>
    parents ? new Set() : 'all',
  );
  const group = useRef<HTMLDivElement>(null);
  const complete = opened === 'all' || opened.size === order.length;
  const last = opened !== 'all' ? [...opened].at(-1) : undefined;

  function uncover(id: string, button: HTMLButtonElement, keyboard: boolean) {
    if (keyboard) {
      const buttons = Array.from(
        group.current?.querySelectorAll<HTMLButtonElement>('[data-covered]') ??
          [],
      );
      const next = buttons[(buttons.indexOf(button) + 1) % buttons.length];
      if (next && next !== button) next.focus();
      else group.current?.focus({ preventScroll: true });
    }
    setOpened((current) =>
      current === 'all' ? current : new Set(current).add(id),
    );
  }

  useEffect(() => {
    if (!parents) group.current?.scrollIntoView({ block: 'nearest' });
  }, [parents]);

  const result = (
    <div
      className="mx-auto w-full max-w-md"
      ref={group}
      tabIndex={-1}
      aria-label="新生灵兽"
    >
      <div className="flex flex-col items-center gap-2">
        <BeastIcon
          speciesId={beast.speciesId}
          isMutant={beast.isMutant}
          className="text-[clamp(110px,20dvh,184px)]"
        />
        <h2 className="text-center text-lg font-semibold break-words">
          {beast.name}
          {complete && (
            <>
              {' '}
              · <span className="font-mono">{beast.skills.length}</span> 技能
            </>
          )}
        </h2>
      </div>
      {order.length === 0 && (
        <p className="text-ink-secondary mt-3 text-center text-xs">暂无技能</p>
      )}
      <div
        role="group"
        aria-label="融合技能"
        className={`mt-4 grid grid-cols-4 gap-2.5 sm:grid-cols-5 ${styles.grid}`}
      >
        {order.map(({ id, innate, kept }, index) => {
          const shown = opened === 'all' || opened.has(id);
          const flip = shown && opened !== 'all';
          const glow =
            !shown && (innate || (kept && BEAST_ADVANCED_SKILL_IDS.has(id)));
          const label = innate ? '先天' : kept ? '已继承' : '未继承';
          return (
            <div
              key={id}
              className={styles.slot}
              data-appear={!!parents || undefined}
              data-innate={innate || undefined}
              data-flip={flip || undefined}
              style={
                {
                  '--phase': `${-index * 0.79}s`,
                  '--delay': `${index * 17}ms`,
                } as CSSProperties
              }
            >
              {!shown ? (
                <Button
                  variant="icon"
                  className={`${styles.cover} border-ink/20 bg-bgpaper text-ink-secondary hover:border-ink/40`}
                  aria-label={
                    innate
                      ? `揭晓第 ${index + 1} 格先天技能`
                      : `揭晓第 ${index + 1} 格`
                  }
                  onClick={(event) =>
                    uncover(id, event.currentTarget, event.detail === 0)
                  }
                  data-covered="true"
                >
                  {glow && (
                    <span aria-hidden className={styles.light}>
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </Button>
              ) : (
                <div className={styles.face} role="group" aria-label={label}>
                  <div className={kept ? undefined : 'opacity-50 grayscale'}>
                    <BeastSkillTile skillId={id} />
                  </div>
                </div>
              )}
              {(!shown || flip) && (
                <span aria-hidden className={styles.back}>
                  <GameIcon
                    value="icon:beast-fusion-question"
                    monochrome
                    className={styles.question}
                  />
                </span>
              )}
              {innate && (
                <span aria-hidden className={styles.badge}>
                  先天
                </span>
              )}
            </div>
          );
        })}
      </div>
      <span className="sr-only" role="status">
        {last &&
          `${beastSkillPresentation(last).name}，${beast.skills.includes(last) ? '已保留' : '未继承'}。`}
        {complete && `共 ${beast.skills.length} 技能`}
      </span>
      {!complete ? (
        <div className="mt-3 text-center">
          <Button className="min-h-11" onClick={() => setOpened('all')}>
            全部揭晓
          </Button>
        </div>
      ) : (
        <>
          <div className="text-ink-secondary mt-4 flex items-center justify-center gap-2 text-xs">
            <span>
              <span className="font-mono">{beast.level}</span> 级
            </span>
            <FusionIdentityTag beast={beast} />
          </div>
          <FusionAttributes beast={beast} />
        </>
      )}
      {complete && children}
    </div>
  );

  if (!parents) return result;

  return (
    <Dialog.Root
      open
      disablePointerDismissal
      onOpenChange={(open, event) => {
        if (open) return;
        if (complete) onContinue();
        else {
          event.cancel();
          if (playing) setPlaying(false);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Popup
          aria-label="灵兽融合"
          className="text-ink fixed inset-0 z-[60] h-dvh outline-none"
        >
          <ImmersiveGameFrame surface="paper" showTask={false} scrollContent>
            <div className="flex min-h-full flex-col justify-center pt-[max(var(--app-safe-top),1rem)] pr-[max(env(safe-area-inset-right),1rem)] pb-[max(env(safe-area-inset-bottom),1rem)] pl-[max(env(safe-area-inset-left),1rem)]">
              {playing ? (
                <FusionInk
                  parents={parents}
                  beast={beast}
                  onFinish={setPlaying}
                />
              ) : (
                result
              )}
            </div>
          </ImmersiveGameFrame>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
