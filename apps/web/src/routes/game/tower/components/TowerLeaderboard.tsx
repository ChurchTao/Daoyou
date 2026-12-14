import { ContentState } from '@app/components/design-system/content-state';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { OptionStrip } from '@app/components/design-system/tabs';
import { GameLoadingState } from '@app/components/game-shell';

import type { RealmType } from '@daoyou/constants/realms';
import type { TowerLeaderboardEntry } from '@daoyou/game-domain/tower';
import { TOWER_ELIGIBLE_REALMS } from '@daoyou/game-rules/tower';

interface TowerLeaderboardProps {
  activeRealm: RealmType;
  entries: TowerLeaderboardEntry[];
  loading: boolean;
  onRealmChange: (realm: RealmType) => void;
}

export function TowerLeaderboard({
  activeRealm,
  entries,
  loading,
  onRealmChange,
}: TowerLeaderboardProps) {
  return (
    <div className="w-full min-w-0 space-y-6">
      <div className="md:hidden">
        <SelectField
          value={activeRealm}
          onValueChange={(value) => onRealmChange(value as RealmType)}
        >
          {TOWER_ELIGIBLE_REALMS.map((realm) => (
            <SelectOption key={realm} value={realm}>
              {realm}榜
            </SelectOption>
          ))}
        </SelectField>
      </div>

      <OptionStrip
        className="hidden md:block"
        options={TOWER_ELIGIBLE_REALMS.map((realm) => ({
          label: `${realm}榜`,
          value: realm,
        }))}
        value={activeRealm}
        onValueChange={(value) => onRealmChange(value as RealmType)}
      />

      {loading ? (
        <GameLoadingState message="正在校准榜位……" variant="inline" />
      ) : entries.length === 0 ? (
        <ContentState kind="empty">本周此境尚无人留名。</ContentState>
      ) : (
        <div className="space-y-4">
          {entries.map((entry) => (
            <div
              key={`${entry.recordedRealm}:${entry.cultivatorId}`}
              className="border-ink/15 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-4 border-b border-dashed pb-3 last:border-b-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-crimson min-w-12 font-mono text-sm font-semibold">
                    第 {entry.rank} 名
                  </span>
                  <span className="min-w-0 truncate font-semibold">
                    {entry.name}
                    {entry.title ? `「${entry.title}」` : ''}
                  </span>
                </div>
                <div className="text-ink-secondary mt-1 truncate text-xs">
                  境界：{entry.realm} {entry.realmStage}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-ink font-mono text-lg font-semibold">
                  {entry.highestFloor} 层
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
