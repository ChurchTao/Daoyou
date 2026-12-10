import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Drawer } from '@app/components/design-system/drawer';
import { Notice } from '@app/components/design-system/notice';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import type {
  AttributePlanPreviewData,
  AttributePlansData,
} from '@daoyou/contracts/character/attributes';
import {
  CHARACTER_ATTRIBUTE_LABELS,
  type Attributes,
} from '@daoyou/game-domain/character';
import { totalAttributePoints } from '@daoyou/game-rules/progression/attributes';
import { useEffect, useRef, useState } from 'react';
import {
  createEmptyAttributeDraft,
  sumAttributeDraft,
  updateAttributeDraftPoints,
} from './attributeAllocationControlLogic';
import { AttributePointInput } from './AttributePointInput';
import { CharacterSheetRow } from './CharacterSheetRow';

const endpoint = '/api/cultivator/attributes/plans';
const keys = Object.keys(CHARACTER_ATTRIBUTE_LABELS) as (keyof Attributes)[];

function jsonPost(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

async function readData<T>(url: string, init: RequestInit): Promise<T> {
  const response = await apiFetch(url, { ...init, cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? '加点方案读取失败');
  return result.data as T;
}

type ReadResult<T> = { key: string; data: T } | { key: string; error: string };

export function AttributePlansDrawer({
  profileVersion,
  onClose,
}: {
  profileVersion: number;
  onClose: () => void;
}) {
  const { add: addToast } = Toast.useToastManager();
  const { mutate } = useResourceMutation();
  const [selectedSlot, setSelectedSlot] = useState<number>();
  const [creatingSlot, setCreatingSlot] = useState<number>();
  const [draft, setDraft] = useState(createEmptyAttributeDraft);
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [mutationError, setMutationError] = useState<string>();
  const [listResult, setListResult] =
    useState<ReadResult<AttributePlansData>>();
  const [previewResult, setPreviewResult] =
    useState<ReadResult<AttributePlanPreviewData>>();
  const request = useRef<{ payload: string; id: string }>(undefined);
  const busy = useRef(false);
  const listKey = JSON.stringify([profileVersion, refresh]);
  const previewKey = JSON.stringify([listKey, selectedSlot]);
  const list = listResult?.key === listKey ? listResult : undefined;
  const preview = previewResult?.key === previewKey ? previewResult : undefined;
  const plans = list && 'data' in list ? list.data : undefined;
  const target = preview && 'data' in preview ? preview.data : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void readData<AttributePlansData>(endpoint, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setListResult({ key: listKey, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setListResult({
            key: listKey,
            error: error instanceof Error ? error.message : '加点方案读取失败',
          });
      });
    return () => controller.abort();
  }, [listKey]);

  useEffect(() => {
    if (selectedSlot === undefined) return;
    const controller = new AbortController();
    void readData<AttributePlanPreviewData>(endpoint + '/preview', {
      ...jsonPost({ slot: selectedSlot }),
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted)
          setPreviewResult({ key: previewKey, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setPreviewResult({
            key: previewKey,
            error: error instanceof Error ? error.message : '方案预览失败',
          });
      });
    return () => controller.abort();
  }, [selectedSlot, previewKey]);

  async function submit(action: 'create' | 'activate', body: object) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setMutationError(undefined);
    const payload = JSON.stringify([action, body]);
    if (request.current?.payload !== payload)
      request.current = { payload, id: crypto.randomUUID() };
    try {
      const response = await apiFetch(
        endpoint + '/' + action,
        jsonPost({
          ...body,
          requestId: request.current.id,
        }),
      );
      if (response.status === 409) setRefresh((value) => value + 1);
      await mutate(Promise.resolve(response));
      addToast({
        title: action === 'create' ? '备用加点方案已保存' : '加点方案已切换',
        type: 'success',
      });
      setSelectedSlot(undefined);
      setCreatingSlot(undefined);
      setDraft(createEmptyAttributeDraft());
      setRefresh((value) => value + 1);
      request.current = undefined;
    } catch (error) {
      setMutationError(
        error instanceof Error ? error.message : '加点方案操作失败',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const slots = plans
    ? Array.from({ length: plans.slotLimit }, (_, index) => index + 1)
    : [];
  const emptySlot = slots.find(
    (slot) => !plans?.plans.some((plan) => plan.slot === slot),
  );
  const creating = creatingSlot !== undefined && creatingSlot === emptySlot;
  const remaining = (plans?.totalPoints ?? 0) - sumAttributeDraft(draft);

  function showList() {
    setSelectedSlot(undefined);
    setCreatingSlot(undefined);
    setMutationError(undefined);
  }

  return (
    <Drawer.Root
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (!busy.current) onClose();
          })();
      }}
    >
      <Drawer.Surface size="sm" title="加点方案">
        {mutationError ? <Notice>{mutationError}</Notice> : null}
        {!list ? <Notice>正在读取加点方案……</Notice> : null}
        {list && 'error' in list ? (
          <ContentState
            kind="error"
            action={
              <Button onClick={() => setRefresh((value) => value + 1)}>
                重新读取
              </Button>
            }
          >
            {list.error}
          </ContentState>
        ) : null}

        {plans && !creating && selectedSlot === undefined ? (
          <ul className="divide-ink/15 divide-y">
            {slots.map((slot) => {
              const entry = plans.plans.find((plan) => plan.slot === slot);
              const active = slot === plans.activeSlot;
              return (
                <li
                  key={slot}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold">方案 {slot}</p>
                    <p className="text-ink-secondary mt-1 text-xs">
                      {active ? '当前使用' : entry ? '备用' : '尚未建立'}
                      {entry ? (
                        <>
                          {' '}
                          · 已投入{' '}
                          <span className="font-mono">
                            {totalAttributePoints(entry.points)}
                          </span>{' '}
                          点
                        </>
                      ) : null}
                    </p>
                  </div>
                  {entry && !active ? (
                    <Button
                      onClick={() => {
                        setMutationError(undefined);
                        setSelectedSlot(slot);
                      }}
                    >
                      预览切换
                    </Button>
                  ) : slot === emptySlot ? (
                    <Button
                      onClick={() => {
                        setMutationError(undefined);
                        setCreatingSlot(slot);
                      }}
                    >
                      建立方案
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {creating && plans && emptySlot !== undefined ? (
          <section className="space-y-4">
            <p className="text-sm">
              方案 {emptySlot} 可从零配置一次。保存后，可切换至此方案。
            </p>
            <p className="text-sm" aria-live="polite">
              待分配{' '}
              <span className="font-mono font-semibold">{remaining}</span> 点
            </p>
            <div className="divide-ink/15 divide-y">
              {keys.map((key) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <span>{CHARACTER_ATTRIBUTE_LABELS[key]}</span>
                  <AttributePointInput
                    label={CHARACTER_ATTRIBUTE_LABELS[key]}
                    points={draft[key]}
                    remaining={remaining}
                    disabled={pending}
                    onChange={(update) =>
                      setDraft((previous) =>
                        updateAttributeDraftPoints(
                          previous,
                          key,
                          plans.totalPoints,
                          update,
                        ),
                      )
                    }
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" disabled={pending} onClick={showList}>
                返回
              </Button>
              <Button
                variant="primary"
                loading={pending}
                disabled={remaining < 0}
                onClick={() =>
                  void submit('create', {
                    slot: emptySlot,
                    attributeBasis: plans.basis,
                    points: draft,
                  })
                }
              >
                保存方案
              </Button>
            </div>
          </section>
        ) : null}

        {selectedSlot !== undefined ? (
          <section className="space-y-4">
            {!preview ? <Notice>正在读取方案属性……</Notice> : null}
            {preview && 'error' in preview ? (
              <ContentState kind="error">{preview.error}</ContentState>
            ) : null}
            {target ? (
              <>
                <div>
                  <p className="text-sm">
                    启用方案 {target.slot}，当前方案 {target.activeSlot}{' '}
                    将自动保存。
                  </p>
                  <p className="mt-1 text-sm">
                    切换后可分配{' '}
                    <span className="font-mono font-semibold">
                      {target.unallocatedPoints}
                    </span>{' '}
                    点
                  </p>
                </div>
                <dl>
                  {keys.map((key) => (
                    <CharacterSheetRow
                      key={key}
                      label={CHARACTER_ATTRIBUTE_LABELS[key]}
                    >
                      <span className="font-mono">
                        {target.nextAttributes[key]}
                      </span>
                    </CharacterSheetRow>
                  ))}
                </dl>
              </>
            ) : null}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" disabled={pending} onClick={showList}>
                返回
              </Button>
              {target ? (
                <Button
                  variant="primary"
                  loading={pending}
                  onClick={() =>
                    void submit('activate', {
                      slot: target.slot,
                      attributeBasis: target.basis,
                    })
                  }
                >
                  确认切换
                </Button>
              ) : null}
            </div>
          </section>
        ) : null}
      </Drawer.Surface>
    </Drawer.Root>
  );
}
