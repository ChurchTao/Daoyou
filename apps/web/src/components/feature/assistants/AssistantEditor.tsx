import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ChoiceButton } from '@app/components/design-system/choices';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { Input } from '@app/components/design-system/input';
import { OptionStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import {
  AssistantRoster,
  type Companion,
} from '@app/components/feature/assistants/AssistantRoster';
import { roles } from '@app/components/feature/assistants/roles';
import { cn } from '@app/lib/cn';
import { useSectCombatState } from '@app/lib/resources/player';
import type { AssistantPreset } from '@daoyou/game-domain/assistants';
import {
  recommendAssistants,
  resolveAssistantSlots,
} from '@daoyou/game-rules/assistants/recommend';
import { useState } from 'react';
import { AssistantAvatar } from './AssistantAvatar';
import {
  type AssistantActionProps,
  useAssistantActions,
} from './useAssistantActions';

type Panel =
  | { kind: 'rename'; name: string }
  | { kind: 'recommend'; slots: AssistantPreset['slots'] }
  | { kind: 'replace'; person: Companion };

export function AssistantEditor(props: AssistantActionProps) {
  const { directory, stale } = props;
  const { book, characters } = directory;
  const { save, busy, purchase } = useAssistantActions(props);
  const { add } = Toast.useToastManager();
  const sect = useSectCombatState();
  const [index, setIndex] = useState(book.active ?? 0);
  const [seat, setSeat] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>();
  const [revision, setRevision] = useState(book.revision);
  // 切回窗口时目录可能已被另一端修改，不能沿用旧的选席或覆盖确认。
  if (revision !== book.revision) {
    setRevision(book.revision);
    setPanel(undefined);
    setSeat(null);
  }
  const disabled = busy || stale;
  const preset = book.presets[index];
  const find = (id: string | null) => characters.find((c) => c.id === id);
  const selected = seat === null ? null : preset.slots[seat];
  function select(i: number, j: number | null = null) {
    setIndex(i);
    setSeat(j);
    setPanel(undefined);
  }
  function replace(j: number, person?: Companion) {
    const slots: AssistantPreset['slots'] = [...preset.slots];
    slots[j] = person?.id ?? null;
    void save({ index, preset: { ...preset, slots } });
  }
  function invite(person: Companion) {
    const target = seat ?? preset.slots.indexOf(null);
    if (target === -1) setPanel({ kind: 'replace', person });
    else replace(target, person);
  }
  function recommendFor(i: number) {
    const target = book.presets[i];
    const [a, b, c] = recommendAssistants(characters, sect.data?.sectId);
    if (!c) return add({ type: 'info', title: '可用道友不足三位' });
    const slots: AssistantPreset['slots'] = [a.id, b.id, c.id];
    if (slots.every((id, i) => id === target.slots[i]))
      return add({ type: 'info', title: '已是推荐阵容' });
    if (target.slots.some(Boolean)) setPanel({ kind: 'recommend', slots });
    else void save({ index: i, preset: { ...target, slots } });
  }
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:gap-6">
      <section
        aria-label="助阵阵容"
        className="min-w-0 lg:col-start-2 lg:row-start-1"
      >
        <OptionStrip
          className="lg:hidden"
          label="编辑阵容"
          value={String(index)}
          disabled={busy}
          onValueChange={(v) => select(Number(v))}
          options={book.presets.map((p, i) => ({
            value: String(i),
            label: (
              <span className="max-w-24 truncate">
                {i === book.active ? '✓ ' : ''}
                {p.name}
              </span>
            ),
          }))}
        />
        {book.presets.map((p, i) => {
          const actual = resolveAssistantSlots(p.slots, characters);
          return (
            <div
              key={i}
              className={cn(
                'space-y-1 py-1 lg:block lg:py-2',
                i !== index && 'hidden',
                i > 0 && 'lg:border-ink/15 lg:border-t',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-1">
                <div className="hidden min-w-0 items-center lg:flex">
                  <Button
                    variant="icon"
                    disabled={busy}
                    aria-pressed={i === index}
                    onClick={() => select(i)}
                  >
                    <span
                      className={cn(
                        'max-w-40 truncate',
                        i === index && 'text-crimson font-semibold',
                      )}
                    >
                      {p.name}
                    </span>
                  </Button>
                </div>
                <div className="flex flex-wrap items-center">
                  <Button
                    variant="secondary"
                    disabled={disabled}
                    onClick={() => {
                      select(i);
                      setPanel({ kind: 'rename', name: p.name });
                    }}
                  >
                    改名
                  </Button>
                  <Button
                    disabled={disabled || (!sect.data && !sect.error)}
                    onClick={() => {
                      select(i);
                      recommendFor(i);
                    }}
                  >
                    推荐搭配
                  </Button>
                  {book.active === i ? (
                    <StatusLabel tone="good">使用中</StatusLabel>
                  ) : (
                    <Button
                      variant="primary"
                      disabled={disabled}
                      aria-label={`启用${p.name}`}
                      onClick={async () => {
                        if (await save({ active: i })) select(i);
                      }}
                    >
                      启用
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {p.slots.map((id, j) => {
                  const original = find(id),
                    person = find(actual[j]);
                  const expired = id !== actual[j];
                  const pressed = index === i && seat === j;
                  return (
                    <ChoiceButton
                      key={j}
                      disabled={busy}
                      className="flex min-w-0 flex-col items-center justify-center px-1"
                      pressed={pressed}
                      aria-label={`${p.name}第${'一二三'[j]}席 ${original?.name ?? '空席'}${expired ? `，替补${person?.name ?? '空缺'}` : ''}`}
                      onPressedChange={() => select(i, pressed ? null : j)}
                    >
                      {person ? (
                        <>
                          <AssistantAvatar person={person} />
                          <span className="truncate">
                            {person.name} ·{' '}
                            {expired ? '替补' : roles[person.role]}
                          </span>
                        </>
                      ) : (
                        <span className="flex h-16 items-center text-2xl">
                          ＋
                        </span>
                      )}
                      {expired && (
                        <span className="text-crimson">
                          {original?.name ?? '原道友'}已失效
                        </span>
                      )}
                    </ChoiceButton>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-x-1">
          {seat !== null ? (
            <>
              <span>
                第{'一二三'[seat]}席 ·{' '}
                {selected ? (find(selected)?.name ?? '已失效') : '空席'}
              </span>
              <div>
                {selected && (
                  <Button disabled={disabled} onClick={() => replace(seat)}>
                    撤下
                  </Button>
                )}
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setSeat(null)}
                >
                  取消
                </Button>
              </div>
            </>
          ) : book.active === null ? (
            <StatusLabel>未启用助阵</StatusLabel>
          ) : (
            <Button
              disabled={disabled}
              variant="secondary"
              onClick={async () => {
                if (await save({ active: null })) select(index);
              }}
            >
              不启用助阵
            </Button>
          )}
        </div>
      </section>
      <AssistantRoster
        directory={directory}
        slots={preset.slots}
        swapping={!!selected}
        busy={disabled}
        onSelect={invite}
        onRemove={replace}
        onPurchase={purchase}
      />
      <Dialog.Root
        open={!!panel}
        onOpenChange={(open) => {
          if (!open && !busy) setPanel(undefined);
        }}
      >
        {panel && (
          <Dialog.Surface
            title={
              panel.kind === 'rename'
                ? '阵容改名'
                : panel.kind === 'recommend'
                  ? `推荐搭配 · ${preset.name}`
                  : `换上${panel.person.name} · ${preset.name}`
            }
            footer={
              panel.kind === 'replace' ? undefined : (
                <DialogActions>
                  <DialogDismiss />
                  <Button
                    variant="primary"
                    disabled={
                      disabled ||
                      (panel.kind === 'rename' && !panel.name.trim())
                    }
                    onClick={() =>
                      void save({
                        index,
                        preset:
                          panel.kind === 'rename'
                            ? { ...preset, name: panel.name.trim() }
                            : { ...preset, slots: panel.slots },
                      })
                    }
                  >
                    {panel.kind === 'rename' ? '保存' : '采用推荐'}
                  </Button>
                </DialogActions>
              )
            }
          >
            {panel.kind === 'rename' ? (
              <Input
                aria-label="阵容名称"
                value={panel.name}
                disabled={busy}
                maxLength={12}
                onChange={(e) => setPanel({ ...panel, name: e.target.value })}
              />
            ) : (
              preset.slots.map((id, j) => {
                const next =
                  panel.kind === 'recommend' ? find(panel.slots[j]) : undefined;
                return (
                  <div
                    key={j}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <span>{find(id)?.name ?? (id ? '已失效' : '空席')}</span>
                    {next ? (
                      <>
                        <span>→</span>
                        <span>
                          {next.name} · {roles[next.role]}
                        </span>
                      </>
                    ) : (
                      panel.kind === 'replace' && (
                        <Button
                          disabled={disabled}
                          onClick={() => replace(j, panel.person)}
                        >
                          替换
                        </Button>
                      )
                    )}
                  </div>
                );
              })
            )}
          </Dialog.Surface>
        )}
      </Dialog.Root>
    </div>
  );
}
