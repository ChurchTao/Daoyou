import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { CombatV6Battle } from '@app/components/feature/combat-v6/CombatV6Battle';
import { CombatV6Page } from '@app/components/feature/combat-v6/CombatV6Page';
import { useCombatV6Session } from '@app/components/feature/combat-v6/useCombatV6Session';

import { apiFetch } from '@app/lib/api/fetch';
import type { BattleCallbackData } from '@app/lib/hooks/dungeon/types';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import type { DungeonSessionView } from '@daoyou/contracts/combat/dungeon';
import type { Cultivator } from '@daoyou/game-domain/character';

export function DungeonBattle({
  battleId,
  title = '秘境遭遇',
  bossGrading,
  onBattleComplete,
}: {
  battleId: string;
  player: Pick<Cultivator, 'id'>;
  title?: string;
  /** 除祟首领战：结束时气血不低于该比例评 S，标题实时显示当前可得评级。 */
  bossGrading?: number;
  onBattleComplete: (data: BattleCallbackData | null) => void;
}) {
  const combat = useCombatV6Session<DungeonSessionView>('/api/dungeon/battle');
  const finish = () => {
    if (!combat.session?.outcome || combat.playing) return;
    void combat.run(async () => {
      const response = await apiFetch('/api/dungeon/battle/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ battleId, requestId: battleId }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? '秘境恢复失败');
      const result = await consumeResourceMutation<{
        callbackData: BattleCallbackData;
      }>(body);
      onBattleComplete(result.callbackData);
    });
  };
  const self = combat.shown?.units.find(
    (unit) => unit.id === combat.session?.controlledUnitId,
  );
  const shownTitle =
    bossGrading !== undefined && self && self.maxHp
      ? `${title} · 气血 ${Math.floor(((self.hp ?? 0) * 100) / self.maxHp)}% · 当前可得 ${
          (self.hp ?? 0) / self.maxHp >= bossGrading ? 'S' : 'A'
        }`
      : title;
  return (
    <CombatV6Page title={shownTitle} active>
      {combat.error ? (
        <ContentState
          kind="error"
          action={
            <Button onClick={() => void combat.refresh(true)}>重试</Button>
          }
        >
          {combat.error}
        </ContentState>
      ) : null}
      {combat.session ? (
        <CombatV6Battle
          allowAbandon={false}
          key={battleId}
          title={shownTitle}
          session={combat.session}
          shown={combat.shown}
          log={combat.log}
          playing={combat.playing}
          pending={combat.pending}
          onCommand={combat.submit}
          onResolve={combat.resolve}
          onAuto={combat.submitAuto}
          onClose={finish}
          onBack={finish}
          back="/game/dungeon"
          backLabel="返回秘境"
        />
      ) : (
        <p>正在恢复遭遇战…</p>
      )}
    </CombatV6Page>
  );
}
