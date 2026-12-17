import { Drawer } from '@app/components/design-system/drawer';
import { DockVitalsOutline } from '@app/components/game-shell/DockVitalsOutline';
import { FloatingDock } from '@app/components/game-shell/FloatingDock';
import { lazy, Suspense, useState } from 'react';
import { AutoStrategyQuickSwitch } from './AutoStrategyQuickSwitch';
import { CultivatorAvatar, RoundCultivatorAvatar } from './CultivatorAvatar';
import { CultivatorVitals } from './CultivatorVitals';
import { useCultivatorDisplayProjection } from './useCultivatorDisplayProjection';

const Food = lazy(() =>
  import('../items/PillQuickbar').then((module) => ({
    default: module.PillQuickbar,
  })),
);

export function CharacterQuickDock({
  blockedReason,
  onUsed,
}: {
  blockedReason?: string;
  onUsed?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { data, error } = useCultivatorDisplayProjection();
  const actor = data?.cultivator;
  const resources = data?.display.resources;
  return (
    <>
      <FloatingDock
        id="character"
        initialEdge="right"
        initialRatio={0.39}
        title="状态"
        label={
          resources
            ? `角色状态 · 气血 ${Math.floor(resources.hp.current)}/${resources.hp.max} · 法力 ${Math.floor(resources.mp.current)}/${resources.mp.max}`
            : '角色状态'
        }
        icon={
          actor ? (
            <CultivatorAvatar
              name={actor.name}
              gender={actor.gender}
              avatarId={actor.avatarId}
              size="96"
              decorative
            />
          ) : (
            '人'
          )
        }
        edgeDecoration={
          resources && (
            <DockVitalsOutline
              hp={resources.hp.percent}
              mp={resources.mp.percent}
            />
          )
        }
        expanded={open}
        onOpen={() => setOpen(true)}
      />
      <Drawer.Root
        open={open}
        onOpenChange={(open) => {
          if (!open) (() => setOpen(false))();
        }}
      >
        <Drawer.Surface
          title="角色状态"
          size="sm"
          header={
            actor
              ? {
                  kind: 'identity',
                  name: actor.name,
                  image: (
                    <RoundCultivatorAvatar
                      name={actor.name}
                      gender={actor.gender}
                      avatarId={actor.avatarId}
                      size="96"
                      className="size-12"
                      decorative
                    />
                  ),
                  detail: (
                    <>
                      {actor.realm} · {actor.realm_stage}
                    </>
                  ),
                }
              : undefined
          }
        >
          {error && (
            <p role="alert" className="text-crimson mb-3 text-sm">
              {error}
            </p>
          )}
          {data ? (
            <div className="space-y-1">
              <CultivatorVitals projection={data} compact />
              {open && actor?.sect && <AutoStrategyQuickSwitch />}
              {blockedReason ? (
                <p role="status" className="text-ink-secondary text-sm">
                  {blockedReason}
                </p>
              ) : (
                <Suspense fallback={<p role="status">正在读取储物袋……</p>}>
                  <Food
                    resources={data.display.resources}
                    disabled={!!error}
                    onUsed={onUsed}
                  />
                </Suspense>
              )}
            </div>
          ) : (
            !error && <p role="status">正在读取角色状态……</p>
          )}
        </Drawer.Surface>
      </Drawer.Root>
    </>
  );
}
