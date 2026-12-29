import { Button } from '@app/components/design-system/button';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Input } from '@app/components/design-system/input';
import { Toast } from '@app/components/design-system/toast';
import {
  AssistantRoster,
  type Companion,
} from '@app/components/feature/assistants/AssistantRoster';
import { GameIcon } from '@app/components/ui/GameIcon';
import { useDesktopLayout } from '@app/lib/hooks/useDesktopLayout';
import type { AssistantPreset } from '@daoyou/game-domain/assistants';
import { resolveAssistantSlots } from '@daoyou/game-rules/assistants/recommend';
import { useLayoutEffect, useRef, useState } from 'react';
import { AssistantPresetCard, AssistantSeats } from './AssistantPresetCard';
import {
  type AssistantActionProps,
  useAssistantActions,
} from './useAssistantActions';

export function AssistantEditor(props: AssistantActionProps) {
  const desktop = useDesktopLayout();
  const [editing, setEditing] = useState<number | null>(null);
  const { directory, stale } = props;
  const { book, characters } = directory;
  const { save, busy } = useAssistantActions(props);
  const { add } = Toast.useToastManager();
  const [rename, setRename] = useState<{
    index: number;
    name: string;
    revision: number;
  }>();
  // 另一端更新阵容后，关闭旧的改名草稿。
  if (rename && rename.revision !== book.revision) setRename(undefined);
  const disabled = busy || stale;
  const index = book.active;
  if (editing !== null && (desktop || editing !== index)) setEditing(null);
  const preset = index === null ? null : book.presets[index];
  const actual: AssistantPreset['slots'] = preset
    ? resolveAssistantSlots(preset.slots, characters)
    : [null, null, null];
  const workspace = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!desktop) return;
    const node = workspace.current;
    if (!node) return;
    const measure = () => {
      let top = 0;
      for (
        let el: HTMLElement | null = node;
        el;
        el = el.offsetParent instanceof HTMLElement ? el.offsetParent : null
      )
        top += el.offsetTop;
      node.style.setProperty('--assistant-top', `${top}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (let parent = node.parentElement; parent; parent = parent.parentElement)
      observer.observe(parent);
    return () => observer.disconnect();
  }, [desktop]);
  function renameButton(i: number) {
    const name = book.presets[i].name;
    return (
      <Button
        variant="icon"
        className="text-ink-secondary relative size-11 shrink-0 p-0"
        disabled={disabled}
        aria-label={`修改${name}名称`}
        title="阵容改名"
        onClick={() => setRename({ index: i, name, revision: book.revision })}
      >
        <GameIcon value="icon:assistant-rename" monochrome className="size-5" />
      </Button>
    );
  }
  function updateSlot(j: number, person?: Companion) {
    if (index === null || !preset) {
      add({ type: 'info', title: '请先选择阵容' });
      return;
    }
    const slots: AssistantPreset['slots'] = [...preset.slots];
    slots[j] = person?.id ?? null;
    void save({ index, preset: { ...preset, slots } });
  }
  function invite(person: Companion) {
    const empty = actual.indexOf(null);
    if (empty >= 0) updateSlot(empty, person);
    else add({ type: 'info', title: '阵容已满，点击阵中道友头像可移出' });
  }
  async function edit(i: number) {
    if (index === i || (await save({ active: i }))) setEditing(i);
  }
  const roster = (
    <AssistantRoster
      directory={directory}
      editor={{
        slots: actual,
        busy: disabled,
        onSelect: invite,
        onRemove: updateSlot,
      }}
    />
  );
  return (
    <div
      ref={workspace}
      className="min-w-0 md:grid md:grid-cols-2 md:gap-5 md:[--seat-size:clamp(4rem,calc((100svh-var(--assistant-top)-var(--game-bottom-offset)-11.75rem)/3),7rem)]"
    >
      <section
        aria-label="助阵阵容"
        className="min-w-0 md:col-start-2 md:row-start-1"
      >
        <div className="space-y-2">
          {book.presets.map((_, i) => (
            <AssistantPresetCard
              key={i}
              directory={directory}
              index={i}
              disabled={disabled}
              onSelect={(active) => void save({ active })}
              renameButton={renameButton(i)}
              onEdit={desktop ? undefined : () => void edit(i)}
              onRemove={desktop ? updateSlot : undefined}
            />
          ))}
        </div>
        {!desktop && (
          <Drawer.Root>
            <Drawer.Trigger
              render={<Button className="min-h-11" variant="primary" />}
            >
              道友图鉴
            </Drawer.Trigger>
            <Drawer.Surface
              title="道友图鉴"
              layout="workspace"
              bodyLayout="contained"
              closeLabel="收起"
            >
              <AssistantRoster directory={directory} />
            </Drawer.Surface>
          </Drawer.Root>
        )}
      </section>
      {desktop ? (
        roster
      ) : (
        <Drawer.Root
          open={editing !== null}
          busy={busy}
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
        >
          <Drawer.Surface
            title={preset?.name ?? '编辑阵容'}
            layout="workspace"
            bodyLayout="contained"
            closeLabel="完成"
          >
            {index !== null && (
              <div className="mx-auto mb-3 w-full max-w-80 shrink-0">
                <AssistantSeats
                  directory={directory}
                  index={index}
                  disabled={disabled}
                  onRemove={updateSlot}
                />
              </div>
            )}
            {roster}
          </Drawer.Surface>
        </Drawer.Root>
      )}
      <Dialog.Root
        open={!!rename}
        onOpenChange={(open) => {
          if (!open && !busy) setRename(undefined);
        }}
      >
        {rename && (
          <Dialog.Surface
            title="阵容改名"
            footer={
              <DialogActions>
                <DialogDismiss />
                <Button
                  variant="primary"
                  disabled={disabled || !rename.name.trim()}
                  onClick={() =>
                    void save({
                      index: rename.index,
                      preset: {
                        ...book.presets[rename.index],
                        name: rename.name.trim(),
                      },
                    })
                  }
                >
                  保存
                </Button>
              </DialogActions>
            }
          >
            <Input
              aria-label="阵容名称"
              value={rename.name}
              disabled={busy}
              maxLength={12}
              onChange={(e) => setRename({ ...rename, name: e.target.value })}
            />
          </Dialog.Surface>
        )}
      </Dialog.Root>
    </div>
  );
}
