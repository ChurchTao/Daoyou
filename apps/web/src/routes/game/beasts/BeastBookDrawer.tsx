import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { QuantityInput } from '@app/components/design-system/quantity-input';
import { Toast } from '@app/components/design-system/toast';
import { BeastIcon } from '@app/components/feature/beasts/BeastIcon';
import {
  combatV6Request,
  mutationBody,
} from '@app/components/feature/combat-v6/request';
import { CraftInventoryPanel } from '@app/components/feature/items/CraftInventoryPanel';
import {
  inventoryFilterActive,
  matchesInventoryFilters,
  type InventoryFilter,
} from '@app/components/feature/items/inventoryFilterModel';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';

import { apiFetch } from '@app/lib/api/fetch';
import { useInventoryBag } from '@app/lib/resources/bag';
import { useCraftStorage } from '@app/lib/resources/craftStorage';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import type { BeastPickerPage } from '@daoyou/contracts/beasts';
import type { InventoryView } from '@daoyou/contracts/inventory';
import { BEAST_REFINEMENT } from '@daoyou/game-content/beasts';
import { BEAST_REJUVENATION } from '@daoyou/game-content/items/beasts';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { isBeastRecoveryEffect } from '@daoyou/game-domain/consumables';
import { ConsumableFactsSchema } from '@daoyou/game-domain/inventory';
import {
  beastRejuvenationReason,
  previewBeastFeeding,
} from '@daoyou/game-rules/beasts/growth';
import { beastSkillPresentation } from '@daoyou/game-rules/beasts/presentation';
import { beastRefinementReason } from '@daoyou/game-rules/beasts/refinement';
import { itemDefinition } from '@daoyou/game-rules/inventory';
import { useEffect, useRef, useState } from 'react';

function formatFeedingGains({
  gained = 0,
  lifespanGained = 0,
  hpRestored = 0,
  mpRestored = 0,
}: {
  gained?: number;
  lifespanGained?: number;
  hpRestored?: number;
  mpRestored?: number;
}) {
  return (
    [
      ['修为', gained],
      ['寿元', lifespanGained],
      ['气血', hpRestored],
      ['法力', mpRestored],
    ] as const
  )
    .filter(([, amount]) => amount > 0)
    .map(([label, amount]) => `${label} +${amount.toLocaleString()}`);
}

export function BeastBookDrawer({
  beastId,
  mode = 'learn',
  close,
  onUpdate,
}: {
  beastId: string;
  mode?: 'learn' | 'refine' | 'rejuvenate' | 'feed';
  close: () => void;
  onUpdate: (beast: SummonedBeast) => void;
}) {
  const feeding = mode === 'feed';
  const refining = mode === 'refine';
  const rejuvenating = mode === 'rejuvenate';
  const actionName = feeding
    ? '喂养'
    : refining
      ? '洗炼'
      : rejuvenating
        ? '洗点'
        : '领悟传承';
  const itemName = feeding
    ? '丹药或灵果'
    : refining
      ? '灵露'
      : rejuvenating
        ? '化生果'
        : '传承灵印';
  const itemKind = feeding
    ? 'consumable'
    : refining
      ? 'beast_refinement'
      : rejuvenating
        ? 'beast_rejuvenation'
        : 'beast_book';
  const { add: addToast } = Toast.useToastManager();
  const bagQuery = useInventoryBag();
  const [source, setSource] = useState<'bag' | 'storage'>('bag');
  const [filter, setFilter] = useState<InventoryFilter>({ kind: itemKind });
  const storage = useCraftStorage(filter, source === 'storage');
  const inventory = source === 'bag' ? bagQuery.data : storage.view;
  const inventoryError = source === 'bag' ? bagQuery.error : storage.error;
  const inventoryLoading =
    source === 'bag' ? bagQuery.isRefreshing : storage.loading;
  const [record, setRecord] = useState<{
    beast: SummonedBeast;
    ownerLevel: number;
  }>();
  const unavailable = !inventory || inventoryLoading || !!inventoryError;
  const [selectedItem, setSelectedItem] =
    useState<InventoryView['items'][number]>();
  const [refinementBefore, setRefinementBefore] = useState<SummonedBeast>();
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const busy = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void combatV6Request<BeastPickerPage>(
      `/api/combat-v6/beasts/picker?beast=${encodeURIComponent(beastId)}`,
      { signal: controller.signal },
    )
      .then((page) => {
        const beast = page.beasts.find((entry) => entry.id === beastId);
        if (!controller.signal.aborted && beast)
          setRecord({ beast, ownerLevel: page.ownerLevel });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          addToast({
            title: e instanceof Error ? e.message : '读取失败',
            type: 'danger',
          });
      });
    return () => controller.abort();
  }, [beastId, refresh, addToast]);
  const beast = record?.beast;
  const ownerLevel = record?.ownerLevel;
  function bookReason(item: InventoryView['items'][number]) {
    const definition = itemDefinition(item.definitionId);
    if (feeding) {
      if (definition.kind !== 'consumable') return '此物品不能用于喂养灵兽。';
      if (!beast || ownerLevel === undefined) return '正在核对灵兽状态。';
      try {
        previewBeastFeeding(
          beast,
          ConsumableFactsSchema.parse(item.instanceData).spec,
          1,
          ownerLevel,
        );
        return '';
      } catch (e) {
        return e instanceof Error ? e.message : '不可喂养';
      }
    }
    if (refining) {
      if (!beast || ownerLevel === undefined) return '正在核对灵兽状态。';
      const dew = BEAST_REFINEMENT.items.find(
        (entry) => entry.id === item.definitionId,
      );
      const reason = beastRefinementReason(
        beast,
        item.definitionId,
        ownerLevel,
      );
      if (reason) return reason;
      if (dew && item.quantity < dew.consumeQuantity) return '灵露数量不足。';
      return '';
    }
    if (rejuvenating) {
      if (
        definition.kind !== 'beast_rejuvenation' ||
        item.definitionId !== BEAST_REJUVENATION.id
      )
        return '此物品不是化生果。';
      if (!beast) return '正在核对灵兽状态。';
      return beastRejuvenationReason(beast);
    }
    if (definition.kind !== 'beast_book') return '此物品不是传承灵印。';
    if (!definition.skillId) return '此灵印已无法用于领悟传承。';
    if (!beast || ownerLevel === undefined) return '正在核对灵兽状态。';
    if (beast.level > ownerLevel) return '灵兽等级超过人物等级上限。';
    if (beast.skills.includes(definition.skillId!)) return '灵兽已拥有此技能。';
    return '';
  }
  const candidates =
    record && inventory
      ? inventory.items.filter((item) =>
          source === 'storage' || !inventoryFilterActive(filter)
            ? true
            : matchesInventoryFilters(item, filter),
        )
      : [];
  const selected = refining
    ? (candidates.find((item) => item.id === selectedItem?.id) ??
      candidates.find(
        (item) =>
          item.definitionId === selectedItem?.definitionId && !bookReason(item),
      ))
    : (candidates.find((item) => item.id === selectedItem?.id) ?? selectedItem);
  const selectedSkillId = selected
    ? itemDefinition(selected.definitionId).skillId
    : undefined;
  const learningEffect =
    beast?.skills.length === 0 ? '学会第一项技能' : '随机换掉一项已有技能';
  const selectedSkillName = selectedSkillId
    ? beastSkillPresentation(selectedSkillId).name
    : undefined;
  const consumeQuantity =
    BEAST_REFINEMENT.items.find((item) => item.id === selected?.definitionId)
      ?.consumeQuantity ?? 1;
  let feedingPreview: ReturnType<typeof previewBeastFeeding> | undefined;
  let feedingError = '';
  let skipsEffects = false;
  if (feeding && selected && beast && ownerLevel !== undefined) {
    try {
      if (quantity > selected.quantity) throw new Error('物品数量不足');
      const { spec } = ConsumableFactsSchema.parse(selected.instanceData);
      feedingPreview = previewBeastFeeding(beast, spec, quantity, ownerLevel);
      skipsEffects =
        spec.kind !== 'talisman' &&
        !feedingPreview.gained &&
        spec.operations.some((operation) => !isBeastRecoveryEffect(operation));
    } catch (e) {
      feedingError = e instanceof Error ? e.message : '不可喂养';
    }
  }
  const valid =
    !unavailable && !!selected && !bookReason(selected) && !feedingError;
  const requiresConfirmation = !feeding || !!feedingPreview?.wasted;

  async function learn() {
    if (
      busy.current ||
      unavailable ||
      !valid ||
      (requiresConfirmation && !confirming)
    )
      return;
    busy.current = true;
    setPending(true);
    const signal = lifetime.current!.signal;
    let committed = false;
    try {
      const result = await consumeResourceMutation<{
        gained?: number;
        lifespanGained?: number;
        hpRestored?: number;
        mpRestored?: number;
        level?: number;
        oldSkill?: string;
        newSkill?: string;
        oldSkillCount?: number;
        newSkillCount?: number;
      }>(
        await apiFetch('/api/combat-v6/inventory', {
          ...mutationBody({
            action: mode,
            id: selected!.id,
            revision: selected!.revision,
            beastId,
            beastRevision: beast!.revision,
            ...(feeding ? { quantity } : {}),
          }),
          signal,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      committed = true;
      if (signal.aborted) return;
      if (refining) setRefinementBefore(beast);
      const page = await combatV6Request<BeastPickerPage>(
        `/api/combat-v6/beasts/picker?beast=${encodeURIComponent(beastId)}`,
        { signal },
      );
      const next = page.beasts.find((entry) => entry.id === beastId);
      if (!signal.aborted && next) {
        setRecord({ beast: next, ownerLevel: page.ownerLevel });
        onUpdate(next);
        bagQuery.invalidate();
        storage.reload();
        if (!refining) setSelectedItem(undefined);
        addToast({
          title: feeding
            ? `喂养完成，${formatFeedingGains(result).join('，')}${result.gained ? `，当前${result.level}级` : ''}。`
            : refining
              ? `已重归初生，技能 ${result.oldSkillCount} → ${result.newSkillCount} 项。`
              : rejuvenating
                ? '洗点完成，属性点已重置。'
                : result.oldSkill
                  ? `${beastSkillPresentation(result.oldSkill).name} → ${beastSkillPresentation(result.newSkill!).name}`
                  : `已领悟${beastSkillPresentation(result.newSkill!).name}`,
          type: 'success',
        });
      }
    } catch (e) {
      bagQuery.invalidate();
      storage.reload();
      if (!signal.aborted) {
        addToast({
          title: committed
            ? '操作已完成，灵兽状态刷新失败，请刷新后查看。'
            : e instanceof Error
              ? e.message
              : '操作失败',
          type: 'danger',
        });
        setRecord(undefined);
        setRefresh((value) => value + 1);
      }
    } finally {
      busy.current = false;
      if (!signal.aborted) {
        setPending(false);
        setConfirming(false);
      }
    }
  }
  return (
    <>
      <Drawer.Root
        busy={pending || confirming}
        open={true}
        onOpenChange={(open) => {
          if (!open)
            (() => {
              if (!busy.current && !confirming) close();
            })();
        }}
      >
        <Drawer.Surface
          layout="workspace"
          title={actionName}
          header={
            beast
              ? {
                  kind: 'identity',
                  name: beast.name,
                  image: (
                    <BeastIcon
                      speciesId={beast.speciesId}
                      isMutant={beast.isMutant}
                      className="text-5xl"
                    />
                  ),
                  detail: (
                    <>
                      {actionName} ·{' '}
                      <span className="font-mono">{beast.level}</span> 级
                    </>
                  ),
                }
              : undefined
          }
          size="md"
          footer={
            selected ? (
              <div className="space-y-2 text-sm">
                <p>
                  {feeding
                    ? `消耗${quantity}颗`
                    : refining
                      ? `消耗${consumeQuantity}瓶`
                      : rejuvenating
                        ? '消耗1颗'
                        : '消耗1枚'}
                  {selected.name}
                  {feeding
                    ? '。'
                    : refining
                      ? '，重归0级，重新孕育资质、成长与技能。'
                      : rejuvenating
                        ? '，已分配属性点退回待分配，等级与修为不变。'
                        : `，领悟「${selectedSkillName}」，${learningEffect}，结果不可撤销。`}
                </p>
                {refining ? (
                  <p className="text-ink-secondary">
                    当前灵露剩余{' '}
                    <span className="font-mono">{selected.quantity}</span> 瓶
                  </p>
                ) : null}
                {feeding ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span>数量</span>
                    <QuantityInput
                      label="喂养数量"
                      max={Math.min(99, selected.quantity)}
                      value={quantity}
                      disabled={pending || confirming}
                      onValueChange={(value) => setQuantity(Number(value))}
                    />
                  </div>
                ) : null}
                {feedingPreview && beast ? (
                  <p className="font-mono">
                    {formatFeedingGains(feedingPreview).join(' · ')}
                    {feedingPreview.gained > 0 && (
                      <>
                        {' '}
                        · {beast.level}级 → {feedingPreview.beast.level}级
                      </>
                    )}
                    {feedingPreview.lifespanGained > 0 && (
                      <>
                        {' '}
                        · {beast.currentLifespan.toLocaleString()} →{' '}
                        {feedingPreview.beast.currentLifespan.toLocaleString()}
                      </>
                    )}
                  </p>
                ) : null}
                {skipsEffects && (
                  <p className="text-ink-secondary">
                    喂养时跳过附带的人物功效。
                  </p>
                )}
                {feedingPreview?.wasted ? (
                  <p className="text-crimson">
                    达到当前等级上限，将损失
                    {feedingPreview.wasted.toLocaleString()}修为。
                  </p>
                ) : null}
                {!valid ? (
                  <p className="text-ink-secondary">
                    {feedingError || bookReason(selected)}
                  </p>
                ) : null}
                <Button
                  loading={pending}
                  disabled={!valid}
                  onClick={() => {
                    if (!requiresConfirmation) void learn();
                    else setConfirming(true);
                  }}
                >
                  {refining && refinementBefore ? '继续洗炼' : actionName}
                </Button>
              </div>
            ) : null
          }
        >
          <div className="space-y-4 text-sm">
            {refining &&
            refinementBefore &&
            beast &&
            beast.revision !== refinementBefore.revision ? (
              <section className="border-ink/15 border-b pb-4">
                <h3 className="text-teal mb-2">本次洗炼结果</h3>
                <p className="font-mono">
                  成长 {refinementBefore.growth.toFixed(3)} →{' '}
                  {beast.growth.toFixed(3)}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 text-xs">
                  {(
                    [
                      ['attack', '攻击资质'],
                      ['defense', '防御资质'],
                      ['health', '体力资质'],
                      ['mana', '法力资质'],
                      ['speed', '速度资质'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key} className="flex justify-between gap-2 py-1">
                      <dt>{label}</dt>
                      <dd className="font-mono">
                        {refinementBefore.aptitudes[key]} →{' '}
                        {beast.aptitudes[key]}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs">
                  技能 {refinementBefore.skillSlotCapacity} →{' '}
                  {beast.skillSlotCapacity} 项
                </p>
              </section>
            ) : null}
            {refining &&
            refinementBefore &&
            selectedItem &&
            !unavailable &&
            !selected ? (
              <p role="status" className="text-ink-secondary">
                所选灵露当前不可用，请重新选择。
              </p>
            ) : null}
            <CraftInventoryPanel
              source={source}
              onSource={(value) => {
                if (value === 'storage') storage.reload();
                setSource(value);
                if (refining) setSelectedItem(undefined);
              }}
              view={inventory}
              loading={inventoryLoading}
              error={inventoryError}
              filter={filter}
              onFilter={(value) => {
                setFilter(value);
                storage.setPage(0);
              }}
              onPage={storage.setPage}
              onReload={() => {
                if (source === 'bag') void bagQuery.reload();
                else storage.reload();
                setRefresh((value) => value + 1);
              }}
            >
              {record && inventory ? (
                <>
                  <InventoryItems
                    items={candidates}
                    location={source}
                    compact={source === 'bag' && inventoryFilterActive(filter)}
                    quickTouchHint={candidates.length > 0}
                    slotProps={(item) => {
                      const reason = item ? bookReason(item) : '';
                      return {
                        selected: !!item && selected?.id === item.id,
                        disabled: pending || unavailable,
                        quickOnTouch: true,
                        onQuickAction:
                          item && !reason
                            ? () => {
                                setSelectedItem(item);
                                setQuantity(1);
                              }
                            : undefined,
                        children: item
                          ? (hide) =>
                              reason ? (
                                <p className="text-ink-secondary">{reason}</p>
                              ) : (
                                <Button
                                  disabled={pending || unavailable}
                                  onClick={() => {
                                    setSelectedItem(item);
                                    setQuantity(1);
                                    hide();
                                  }}
                                >
                                  选择此{itemName}
                                </Button>
                              )
                          : undefined,
                      };
                    }}
                  />
                  {!candidates.some((item) => !bookReason(item)) ? (
                    <p className="text-ink-secondary">
                      当前没有可用的{itemName}。
                    </p>
                  ) : null}
                </>
              ) : (
                <p>正在读取{itemName}……</p>
              )}
            </CraftInventoryPanel>
          </div>
        </Drawer.Surface>
      </Drawer.Root>
      <AlertDialog.Root
        busy={pending}
        open={confirming}
        onOpenChange={(open) => {
          if (!open)
            (() => {
              if (!busy.current) setConfirming(false);
            })();
        }}
      >
        <AlertDialog.Surface
          title={`确认${actionName}`}
          footer={
            <DialogActions>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => setConfirming(false)}
              >
                取消
              </Button>
              <Button
                variant="primary"
                loading={pending}
                disabled={!valid}
                onClick={() => void learn()}
              >
                确认{actionName}
              </Button>
            </DialogActions>
          }
        >
          <p>
            {feeding ? (
              <>
                为{beast?.name}喂养{quantity}颗{selected?.name}，增加
                {feedingPreview?.gained.toLocaleString()}修为，等级
                {beast?.level} → {feedingPreview?.beast.level}。
                {feedingPreview?.wasted
                  ? `达到当前等级上限，溢出的${feedingPreview.wasted.toLocaleString()}修为将损失。`
                  : ''}
              </>
            ) : refining ? (
              <>
                为{beast?.name}使用
                {selected
                  ? itemDefinition(selected.definitionId).name
                  : '归元灵露'}
                将消耗{consumeQuantity}瓶。
                {beast?.isMutant
                  ? '洗炼后回到0级，仍是变异。每项基础属性20点，另有50点可分配。'
                  : '洗炼后成为0级宝宝。每项基础属性10点，另有50点可分配。'}
                修为与已加的点清零，资质、成长和技能都会重来，原先融合或领悟的技能不会留下，技能也可能变少。
                用掉的传承灵印不退还，不能反悔。
              </>
            ) : rejuvenating ? (
              <>
                为{beast?.name}使用{BEAST_REJUVENATION.name}将消耗1颗。
                等级与修为不变，已分配属性点全部退回待分配。捕获时已有等级的野生，原有点数亏损保留。
                资质、成长、技能、身份、寿元和编组不变。确定洗点吗？
              </>
            ) : (
              <>
                为{beast?.name}领悟「{selectedSkillName}」将消耗1枚
                {selected
                  ? itemDefinition(selected.definitionId).name
                  : '传承灵印'}
                ，{learningEffect}，结果不可撤销。确定领悟吗？
              </>
            )}
          </p>
        </AlertDialog.Surface>
      </AlertDialog.Root>
    </>
  );
}
