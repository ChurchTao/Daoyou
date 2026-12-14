import { Button } from '@app/components/design-system/button';
import { Radio, RadioGroup } from '@app/components/design-system/choices';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { TextareaField } from '@app/components/design-system/input';
import { InfoPopover } from '@app/components/design-system/popover';
import { Toast } from '@app/components/design-system/toast';
import {
  defaultInventoryFilter,
  type InventoryFilter,
} from '@app/components/feature/items/inventoryFilterModel';
import { RoomView, type RoomActorView } from '@app/components/feature/room';
import { GameSceneFrame } from '@app/components/game-shell/GameSceneFrame';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import { daoEquipmentTemplateOf } from '@daoyou/game-content/equipment/base';
import { DAO_EQUIPMENT_FORGING } from '@daoyou/game-content/equipment/forging';
import { DAO_WEAPONS } from '@daoyou/game-content/equipment/weapons';
import {
  DAO_WEAPON_TYPES,
  EQUIPMENT_ATTRIBUTE_NAMES,
  FORGE_INTENT_MAX_LENGTH,
} from '@daoyou/game-domain/equipment';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import { daoEquipmentBaseRange } from '@daoyou/game-rules/equipment/forging';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useBeforeUnload, useBlocker, useNavigate } from 'react-router';
import { ForgingFurnace } from './ForgingFurnace';
import { ForgingInventory, type ForgeFilter } from './ForgingInventory';
import { useForgingSession, type ForgeItem } from './useForgingSession';

const boostPercent = Number(
  (DAO_EQUIPMENT_FORGING.boostPerMaterial * 100).toFixed(6),
);
const maxBoostPercent = Number(
  (DAO_EQUIPMENT_FORGING.boostPerMaterial * 5 * 100).toFixed(6),
);

const facilities: RoomActorView[] = [
  {
    id: 'furnace',
    sigil: '🔥',
    name: '地火器炉',
    guideAnchor: 'forge.furnace',
    identity: '铸造设施',
    responsibility: '依图定形，借地火锻成道装',
    appearance: 'facility',
  },
  {
    id: 'archive',
    sigil: '📜',
    name: '道装图录',
    guideAnchor: 'forge.archive',
    identity: '图纸设施',
    responsibility: '翻阅图纸，择一卷开炉',
    appearance: 'facility',
  },
  {
    id: 'guide',
    sigil: '🪨',
    name: '铸器碑',
    identity: '指引设施',
    responsibility: '辨灵材之性，知铸器之理',
    appearance: 'facility',
  },
  {
    id: 'codex',
    sigil: '📖',
    name: '装备图鉴',
    identity: '器谱',
    responsibility: '查阅各境各部位的基础属性、器蕴与器诀',
    appearance: 'facility',
  },
];
const compactQuery = '(max-width: 767px)';
function subscribeCompact(callback: () => void) {
  const query = window.matchMedia(compactQuery);
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}
const readCompact = () => window.matchMedia(compactQuery).matches;
const readServerCompact = () => false;

export function ForgingRoom() {
  const navigate = useNavigate();
  const [facility, setFacility] = useState('');
  const [filter, setFilter] = useState<InventoryFilter>(defaultInventoryFilter);
  const session = useForgingSession(
    facility === 'archive' ? { kind: 'blueprint' } : filter,
  );
  const [selected, setSelected] = useState<string>();
  const { add: addToast } = Toast.useToastManager();
  const [revealed, setRevealed] = useState(false);
  const [drawer, setDrawer] = useState<'bag' | 'confirm'>();
  const compact = useSyncExternalStore(
    subscribeCompact,
    readCompact,
    readServerCompact,
  );
  const bagRef = useRef<HTMLElement>(null);
  const blocker = useBlocker(session.pending);
  const resetBlockedNavigation =
    blocker.state === 'blocked' ? blocker.reset : undefined;
  useEffect(() => {
    resetBlockedNavigation?.();
  }, [resetBlockedNavigation]);
  useBeforeUnload((event) => {
    if (session.pending) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  function openBag(next: ForgeFilter) {
    setFilter({ kind: next });
    if (compact) setDrawer('bag');
    else bagRef.current?.focus();
  }
  function choose(item: ForgeItem) {
    setSelected(item.id);
    const message = session.choose(item);
    if (message) addToast({ title: message });
  }
  const bag = (
    <ForgingInventory
      session={session}
      filter={filter}
      onFilter={setFilter}
      selected={selected}
      onChoose={choose}
    />
  );
  const { result } = session;
  const weapon = DAO_WEAPONS[session.weaponType];
  return (
    <GameSceneFrame variant="workflow">
      <div className="space-y-4 text-sm">
        {session.error ? (
          <p role="alert" className="text-crimson">
            {session.error}{' '}
            {session.canRetry ? (
              <Button disabled={session.pending} onClick={session.retry}>
                重试本次开炉
              </Button>
            ) : null}
            <Button
              disabled={session.pending}
              onClick={() => {
                session.reload();
              }}
            >
              重新核对
            </Button>
          </p>
        ) : null}
        {!facility ? (
          <RoomView
            description="地火映壁，炉中尚有余温。图卷、器谱与铸器碑列于炉侧，择一处走近。"
            actors={facilities}
            onSelect={(id) => {
              if (id === 'codex') navigate('/game/craft/refine/codex');
              else setFacility(id);
            }}
            prompt="选择一处设施"
          />
        ) : (
          <>
            <header className="border-ink/10 flex items-center justify-between gap-3 border-b pb-3">
              <h3 className="font-medium">
                {facilities.find((entry) => entry.id === facility)?.name}
              </h3>
              <Button
                disabled={session.pending}
                onClick={() => setFacility('')}
              >
                返回炼器室
              </Button>
            </header>
            {facility === 'furnace' ? (
              <div className="grid gap-6 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                <section className="min-w-0">
                  {compact ? (
                    <div className="flex justify-end">
                      <Button
                        disabled={session.locked}
                        onClick={() => openBag('all')}
                      >
                        选择图纸与灵材
                      </Button>
                    </div>
                  ) : null}
                  <ForgingFurnace
                    session={session}
                    onOpenBag={openBag}
                    revealed={revealed}
                    onReveal={() => {
                      setRevealed(true);
                      addToast({
                        title: `道装已打造，存入${session.result?.destination === 'storage' ? '洞府储藏室' : '储物袋'}。`,
                        type: 'success',
                      });
                    }}
                  />
                  {result ? (
                    revealed ? (
                      <section
                        className="mt-4 space-y-3 text-center"
                        aria-live="polite"
                      >
                        <p className="text-ink-secondary text-xs">
                          {
                            getLevelRealmStage(result.equipment.equipmentLevel)
                              .realm
                          }{' '}
                          · 已收入
                          {result.destination === 'storage'
                            ? '洞府储藏室'
                            : '储物袋'}
                        </p>
                        <div className="flex justify-center gap-4">
                          <Button
                            variant="primary"
                            disabled={!session.view}
                            onClick={() => {
                              session.continueForging();
                              setRevealed(false);
                              setSelected(undefined);
                            }}
                          >
                            继续铸造
                          </Button>
                        </div>
                      </section>
                    ) : (
                      <p
                        role="status"
                        className="text-ink-secondary my-4 text-center text-xs"
                      >
                        炉光渐敛，道装成形……
                      </p>
                    )
                  ) : (
                    <>
                      {session.definition?.slot === 'weapon' ? (
                        <fieldset
                          disabled={session.locked}
                          className="mt-3 space-y-1 disabled:opacity-50"
                        >
                          <legend className="font-medium">法兵器形</legend>
                          <RadioGroup
                            value={session.weaponType}
                            onValueChange={session.setWeaponType}
                            aria-label="法兵器形"
                            name={'weaponType'}
                            className="flex flex-wrap gap-1"
                          >
                            {DAO_WEAPON_TYPES.map((type) => (
                              <label key={type} className="cursor-pointer">
                                <Radio value={type} className="peer sr-only" />
                                <span className="peer-data-checked:bg-crimson/5 peer-data-checked:text-crimson peer-focus-visible:ring-crimson/50 flex h-8 min-w-8 items-center justify-center rounded-sm px-2 peer-focus-visible:ring-1 peer-data-checked:font-semibold">
                                  {DAO_WEAPONS[type].name}
                                </span>
                              </label>
                            ))}
                          </RadioGroup>
                        </fieldset>
                      ) : null}
                      <div className="mt-4 [&_textarea]:min-h-16">
                        <TextareaField
                          label="铸器心念（选填）"

                          size="sm"
                          rows={2}
                          value={session.intent}
                          onChange={(event) =>
                            session.setIntent(event.currentTarget.value)
                          }
                          disabled={session.locked}
                          placeholder="可写所愿、所念，或希望器物呈现的意境。"
                          error={
                            session.intentTooLong
                              ? `铸器心念不能超过${FORGE_INTENT_MAX_LENGTH}字`
                              : undefined
                          }
                        />
                      </div>
                      <p
                        className="text-ink-secondary my-4 min-h-6 text-center text-xs"
                        role="status"
                      >
                        {session.pending
                          ? '地火正盛，灵材入炉，静候成器……'
                          : (session.problem ?? '图材相合，可引地火。')}
                      </p>
                      <footer className="border-ink/10 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                        <div className="space-y-1 text-xs">
                          <p>
                            {session.cost ? (
                              <>
                                <SpiritStones
                                  amount={session.cost.spiritStones}
                                />{' '}
                                · {session.cost.qi} 天地灵气
                              </>
                            ) : (
                              '选择图纸后确定本次消耗'
                            )}
                          </p>
                          <div className="text-ink-secondary flex items-center gap-2">
                            {session.cost
                              ? `${session.cost.quantity} 份灵材 · ${session.cost.rank}起`
                              : '一卷图纸，最多五份灵材'}
                            <InfoPopover label="材料增益规则">
                              每份材料增加 {boostPercent}%，同类最多
                              {maxBoostPercent}
                              %。矿石增益白字择优；天材地宝增益器蕴数量择优；辅助与妖兽材料增益已有附灵数值择优。材料平均品阶越高，白字上下限越高；平均超出门槛两阶封顶。器诀独立随机。
                            </InfoPopover>
                          </div>
                        </div>
                        <span data-guide="forge.fire" className="inline-flex">
                          <Button
                            variant="primary"
                            loading={session.pending}
                            loadingLabel="铸造中……"
                            disabled={
                              session.locked ||
                              !!session.problem ||
                              session.intentTooLong
                            }
                            onClick={() => setDrawer('confirm')}
                          >
                            开炉铸造
                          </Button>
                        </span>
                      </footer>
                    </>
                  )}
                </section>
                {!compact ? (
                  <aside
                    ref={bagRef}
                    tabIndex={-1}
                    aria-label="炼器物品栏"
                    className="border-ink/10 min-w-0 border-l pl-5 focus-visible:outline-none"
                  >
                    {bag}
                  </aside>
                ) : null}
              </div>
            ) : facility === 'archive' ? (
              <ForgingInventory
                session={session}
                filter={{ kind: 'blueprint' }}
                onFilter={setFilter}
                fixedFilter
                onChoose={(item) => {
                  choose(item);
                  setFacility('furnace');
                }}
              />
            ) : (
              <div className="max-w-2xl space-y-6 py-3 text-sm leading-7">
                <section>
                  <h3 className="mb-2 font-medium">依图定形</h3>
                  <p className="text-ink-secondary">
                    图纸决定道装的境界与槽位，不可铸造高于人物境界的图纸。法兵可在炉前选择器形，物攻与法攻各有偏重，治疗不变。目前开放炼气至渡劫道装。每炉需要一卷图纸与规定数量、品质的材料。
                  </p>
                </section>
                <section>
                  <h3 className="mb-2 font-medium">灵材各有所长</h3>
                  <p className="text-ink-secondary">
                    材料刚好达到品阶门槛时使用基础范围，平均高出两阶时达到最高范围，中间逐步提升。矿石偏重白字面板；天材地宝偏重器蕴数量；辅助与妖兽材料偏重附灵数值。同类可叠加择优概率，每份
                    {boostPercent}%，最多 {maxBoostPercent}%。器诀独立随机。
                  </p>
                </section>
                <section>
                  <h3 className="mb-2 font-medium">开炉成器</h3>
                  <p className="text-ink-secondary">
                    铸造可直接使用储物袋或储藏室中的图纸与灵材，旧材料需先从洞府宝库取出。确认开炉时消耗图纸、材料、灵石与天地灵气，成品优先入包，满时存入储藏室。炉前放入、移出不扣除物品。
                  </p>
                </section>
              </div>
            )}
          </>
        )}
        <Drawer.Root
          open={drawer === 'bag' && compact}
          onOpenChange={(open) => {
            if (!open) (() => setDrawer(undefined))();
          }}
        >
          <Drawer.Surface
            layout="workspace"
            title="选择图纸与灵材"
            size="md"
            footer={
              <Button variant="primary" onClick={() => setDrawer(undefined)}>
                选好了
              </Button>
            }
          >
            {bag}
          </Drawer.Surface>
        </Drawer.Root>
        <AlertDialog.Root
          open={drawer === 'confirm'}
          onOpenChange={(open) => {
            if (!open) (() => setDrawer(undefined))();
          }}
        >
          <AlertDialog.Surface
            title="确认开炉"
            footer={
              <DialogActions>
                <Button
                  variant="secondary"
                  onClick={() => setDrawer(undefined)}
                >
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={
                    session.locked || !!session.problem || session.intentTooLong
                  }
                  onClick={() => {
                    setDrawer(undefined);
                    setSelected(undefined);
                    void session.submit();
                  }}
                >
                  确认开炉
                </Button>
              </DialogActions>
            }
          >
            <div className="space-y-3">
              <p>{session.blueprint?.name} ×1</p>
              {session.definition?.slot === 'weapon' ? (
                <div className="space-y-1">
                  <p>器形：{weapon.name}</p>
                  {daoEquipmentTemplateOf(
                    'dao_equipment.standard.weapon.v1',
                  )!.baseStats.map((stat) => {
                    const range = daoEquipmentBaseRange(
                      stat,
                      session.definition!.level!,
                      session.forging?.baseQuality ?? 0,
                      session.weaponType,
                    );
                    return (
                      <p key={stat.attr} className="text-ink-secondary">
                        {EQUIPMENT_ATTRIBUTE_NAMES[stat.attr]}{' '}
                        <span className="font-mono">
                          {range.min}–{range.max}
                        </span>
                      </p>
                    );
                  })}
                </div>
              ) : null}
              {session.intent.trim() ? (
                <p className="text-ink-secondary break-words">
                  心念：{session.intent.trim()}
                </p>
              ) : null}
              {Array.from(session.quantities, ([id, quantity]) => (
                <p key={id}>
                  {session.byId.get(id)?.name} ×{quantity}
                </p>
              ))}
              <p>
                {session.cost && (
                  <SpiritStones amount={session.cost.spiritStones} />
                )}{' '}
                · {session.cost?.qi} 天地灵气
              </p>
            </div>
          </AlertDialog.Surface>
        </AlertDialog.Root>
      </div>
    </GameSceneFrame>
  );
}
