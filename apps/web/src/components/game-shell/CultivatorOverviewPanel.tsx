import { Tabs } from '@app/components/design-system/tabs';
import { CharacterAttributesPanel } from '@app/components/feature/cultivator/CharacterAttributesPanel';
import { useDesktopLayout } from '@app/lib/hooks/useDesktopLayout';
import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router';
import { GameSceneLoading } from './GameSceneFrame';

const CultivatorBiography = lazy(() =>
  import('@app/components/feature/cultivator/CultivatorBiography').then(
    (module) => ({ default: module.CultivatorBiography }),
  ),
);

const ManualRoom = lazy(() =>
  import('@app/components/feature/manuals/ManualRoom').then((module) => ({
    default: module.ManualRoom,
  })),
);
const BodyTrainingPanel = lazy(() =>
  import('@app/components/feature/cultivator/BodyCultivationDetailPanel').then(
    (module) => ({ default: module.BodyCultivationDetailPanel }),
  ),
);
const CharacterCardSettings = lazy(() =>
  import('@app/components/feature/character-card/CharacterCardSettings').then(
    (module) => ({ default: module.CharacterCardSettings }),
  ),
);
const SectMethodCodex = lazy(() =>
  import('@app/components/feature/sect-v6/SectMethodCodex').then((module) => ({
    default: module.SectMethodCodex,
  })),
);
const tabs = [
  { value: 'attributes', label: '人物属性' },
  { value: 'sect', label: '宗门心法' },
  { value: 'innate', label: '先天设定' },
  { value: 'manuals', label: '所修功法' },
  { value: 'body', label: '肉身修炼' },
  { value: 'card', label: '名片设置' },
] as const;

export function CultivatorOverviewPanel() {
  const isDesktop = useDesktopLayout();
  const [params, setParams] = useSearchParams();
  const active = tabs.find((tab) => tab.value === params.get('tab')) ?? tabs[0];
  return (
    <Tabs.Root orientation={isDesktop ? 'vertical' : 'horizontal'} value={active.value}
      onValueChange={(value) => setParams(value === tabs[0].value ? {} : { tab: String(value) })}
      className="grid items-start gap-4 md:grid-cols-[6.5rem_minmax(0,1fr)] md:gap-5">
      <Tabs.List aria-label="角色面板" className="grid min-w-0 grid-cols-3 gap-1 sm:grid-cols-6 md:sticky md:top-3 md:grid-cols-1 md:gap-2">
        {tabs.map((tab) => (
          <Tabs.Tab key={tab.value} value={tab.value}>
            {tab.label}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {tabs.map((tab) => (
        <Tabs.Panel key={tab.value} value={tab.value} className="min-w-0">
        <Suspense fallback={<GameSceneLoading message="正在翻阅角色资料……" />}>
          {tab.value === 'sect' ? (
            <SectMethodCodex />
          ) : tab.value === 'innate' ? (
            <CultivatorBiography />
          ) : tab.value === 'manuals' ? (
            <ManualRoom />
          ) : tab.value === 'body' ? (
            <BodyTrainingPanel />
          ) : tab.value === 'card' ? (
            <CharacterCardSettings />
          ) : (
            <CharacterAttributesPanel />
          )}
        </Suspense>
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}
