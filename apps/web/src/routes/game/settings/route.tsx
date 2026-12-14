import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { GameSceneFrame } from '@app/components/game-shell';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { AccountSettingsTab } from './components/AccountSettingsTab';
import { CombatAutoStrategyTab } from './components/CombatAutoStrategyTab';
import { ConnectionStatusTab } from './components/ConnectionStatusTab';
import { GameSettingsTab } from './components/GameSettingsTab';
import { QiLogsTab } from './components/QiLogsTab';

const SETTINGS_TABS = [
  { label: '游戏设置', value: 'game' },
  { label: '自动战术', value: 'auto' },
  { label: '天地灵气', value: 'qi' },
  { label: '账号管理', value: 'account' },
  { label: '连接状态', value: 'connection' },
] as const;

type SettingsTab = (typeof SETTINGS_TABS)[number]['value'];

function isSettingsTab(value: string | null): value is SettingsTab {
  return SETTINGS_TABS.some((tab) => tab.value === value);
}

export default function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = useMemo(() => {
    const tab = searchParams.get('tab');
    return isSettingsTab(tab) ? tab : 'game';
  }, [searchParams]);

  const handleTabChange = (value: string) => {
    setSearchParams(value === 'game' ? {} : { tab: value }, { replace: true });
  };

  return (
    <GameSceneFrame variant="workflow" title="系统设置">
      <Tabs.Root value={activeTab} onValueChange={handleTabChange}>
        <TabStrip options={SETTINGS_TABS} label="系统设置" />
        <Tabs.Panel value="game" className="pt-2"><GameSettingsTab /></Tabs.Panel>
        <Tabs.Panel value="auto" className="pt-2"><CombatAutoStrategyTab /></Tabs.Panel>
        <Tabs.Panel value="qi" className="pt-2"><QiLogsTab /></Tabs.Panel>
        <Tabs.Panel value="account" className="pt-2"><AccountSettingsTab /></Tabs.Panel>
        <Tabs.Panel value="connection" className="pt-2"><ConnectionStatusTab /></Tabs.Panel>
      </Tabs.Root>
    </GameSceneFrame>
  );
}
