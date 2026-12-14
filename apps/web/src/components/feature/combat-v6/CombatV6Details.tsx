import { Button } from '@app/components/design-system/button';
import { CombatDrawer as Drawer } from '@app/components/design-system/drawer';
import { InfoPopover } from '@app/components/design-system/popover';
import { StatusMention } from '@app/components/feature/skills/SkillDescription';
import { formationEffectLabels } from '@daoyou/game-rules/formations';
import { CombatV6Portrait } from './CombatV6Portrait';
import type { CombatV6Session, CombatV6Unit } from './session';
const attributeLabels: Record<string, string> = {
  physicalAtk: '物攻',
  physicalDef: '物防',
  magicAtk: '法攻',
  magicDef: '法防',
  speed: '速度',
  healPower: '治疗',
};
export function CombatV6Details({
  detailUnit,
  label,
  display,
  formation,
  onClose,
}: {
  detailUnit: CombatV6Unit;
  label: string;
  display: CombatV6Session['display'];
  formation?: CombatV6Session['playerFormation'];
  onClose: () => void;
}) {
  const seat = formation?.seats.find(
    (seat) => seat.cultivatorId === (detailUnit.ownerId ?? detailUnit.id),
  );
  const appearance = display?.unitAppearances?.[detailUnit.id];
  return (
    <Drawer.Root
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Surface
        title={label}
        size="sm"
        headerContent={
          seat ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span
                aria-hidden="true"
                className="min-w-0 text-lg font-semibold"
              >
                {label}
              </span>
              <InfoPopover
                label={`阵位：${seat.name}`}
                trigger={
                  <Button variant="icon" className="cv6-info-tooltip shrink-0">
                    {seat.name}
                  </Button>
                }
              >
                <p>{formationEffectLabels(seat.effects).join(' · ')}</p>
              </InfoPopover>
            </div>
          ) : undefined
        }
      >
        <div className="cv6-detail-identity">
          <span className="cv6-portrait">
            <CombatV6Portrait unit={detailUnit} appearance={appearance} />
          </span>
          {appearance?.speciesName &&
          appearance.speciesName !== detailUnit.name ? (
            <span>{appearance.speciesName}</span>
          ) : null}
        </div>
        {detailUnit && (
          <div className="cv6-detail-body">
            {appearance?.enemyHints && (
              <section aria-label="敌人特色" className="mb-3 space-y-2 text-sm">
                {appearance.enemyHints.traits.map(
                  ({ name, advantage, weakness }) => (
                    <div key={name}>
                      <h3 className="font-semibold">{name}</h3>
                      <p>
                        {advantage}，{weakness}。
                      </p>
                    </div>
                  ),
                )}
                {appearance.enemyHints.actions.map((hint) => (
                  <p key={hint}>{hint}。</p>
                ))}
              </section>
            )}
            <dl>
              <dt>气血</dt>
              <dd className="font-mono">
                {detailUnit.publicBars
                  ? `${detailUnit.hp / 100}%`
                  : `${detailUnit.hp} / ${detailUnit.maxHp}`}
              </dd>
              <dt>法力</dt>
              <dd className="font-mono">
                {detailUnit.publicBars
                  ? `${detailUnit.mp / 100}%`
                  : `${detailUnit.mp} / ${detailUnit.maxMp}`}
              </dd>
              <dt>护盾</dt>
              <dd className="font-mono">
                {detailUnit.publicBars
                  ? `${detailUnit.barriers.reduce((sum, b) => sum + b.current, 0) / 100}% 气血上限`
                  : detailUnit.barriers.reduce((sum, b) => sum + b.current, 0)}
              </dd>
              {!detailUnit.publicBars && (
                <>
                  <dt>伤势</dt>
                  <dd className="font-mono">
                    {detailUnit.wound}（可恢复至{' '}
                    {Math.max(1, detailUnit.maxHp - detailUnit.wound)}）
                  </dd>
                </>
              )}
              {detailUnit.resources.map((r) => (
                <div className="cv6-dl-row" key={r.id}>
                  <dt>{r.name}</dt>
                  <dd className="font-mono">
                    {r.current}
                    {r.max === null ? '' : ` / ${r.max}`}
                  </dd>
                </div>
              ))}
              {Object.entries(detailUnit.attributes ?? {}).map(
                ([key, value]) => (
                  <div className="cv6-dl-row" key={key}>
                    <dt>{attributeLabels[key] ?? '属性'}</dt>
                    <dd className="font-mono">{Math.round(value)}</dd>
                  </div>
                ),
              )}
            </dl>
            <ul>
              {detailUnit.statuses.map((s, index) => (
                <li key={`${s.id}:${index}`}>
                  <StatusMention
                    id={s.id}
                    name={s.name ?? display?.statuses[s.id] ?? '未知状态'}
                    description={s.description}
                  />
                  {' · '}
                  {s.untilBattleEnd ? (
                    '本场持续'
                  ) : (
                    <>
                      <span className="font-mono">{s.remainingRounds}</span>{' '}
                      回合
                    </>
                  )}
                  {s.stacks > 1 ? (
                    <>
                      {' '}
                      · <span className="font-mono">{s.stacks}</span> 层
                    </>
                  ) : null}
                </li>
              ))}
              {detailUnit.barriers.map((b) => (
                <li key={b.id}>
                  {b.name} ·{' '}
                  <span className="font-mono">
                    {detailUnit.publicBars ? `${b.current / 100}%` : b.current}
                  </span>{' '}
                  ·{' '}
                  {b.untilBattleEnd ? (
                    '至战斗结束'
                  ) : (
                    <>
                      <span className="font-mono">{b.remainingRounds}</span>{' '}
                      回合
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Drawer.Surface>
    </Drawer.Root>
  );
}
