import { Button } from '@app/components/design-system/button';
import { ChoiceButton } from '@app/components/design-system/choices';
import { Input } from '@app/components/design-system/input';
import { OptionStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import {
  AssistantRoster,
  type Companion,
} from '@app/components/feature/assistants/AssistantRoster';
import { roles } from '@app/components/feature/assistants/roles';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import { useSectCombatState } from '@app/lib/resources/player';
import type {
  AssistantDirectory,
  AssistantPurchase,
  AssistantSave,
} from '@daoyou/contracts/assistants';
import type {
  AssistantBook,
  AssistantPreset,
} from '@daoyou/game-domain/assistants';
import { recommendAssistants } from '@daoyou/game-rules/assistants/recommend';
import { useRef, useState } from 'react';

const empty = (): AssistantPreset['slots'] => [null, null, null];
const firstOpen = (p: AssistantPreset) => Math.max(0, p.slots.indexOf(null));
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Shanghai',
  hourCycle: 'h23',
});

export function AssistantEditor({
  name,
  beast,
  directory,
  reload,
  update,
  stale,
}: {
  name: string;
  beast: string;
  directory: AssistantDirectory;
  reload: () => Promise<void>;
  update: (d: AssistantDirectory) => void;
  stale: boolean;
}) {
  const { book, characters } = directory;
  const sect = useSectCombatState().data?.sectId;
  const { mutate } = useResourceMutation();
  const { add } = Toast.useToastManager();
  const [index, setIndex] = useState(book.active);
  const [draft, setDraft] = useState<{
    preset: AssistantPreset;
    revision: number;
  }>();
  const editor = useRef<HTMLElement>(null);
  const [seat, setSeat] = useState(() => firstOpen(book.presets[index]));
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const attempt = useRef<{ key: string; requestId: string } | null>(null);
  const preset = draft?.preset ?? book.presets[index];
  const { slots } = preset;
  const conflict = draft && draft.revision !== book.revision;
  const lineup = slots.map((id) => characters.find((c) => c.id === id));
  const expired = slots.some((id, i) => id && !lineup[i]?.available);
  const team = recommendAssistants(characters, sect);
  const editing = !!draft || index !== book.active;
  const disabled = busy || stale || !!conflict;
  const expires = dateFormat.format(new Date(directory.expiresAt));
  function edit(next: AssistantPreset) {
    setDraft({ preset: next, revision: draft?.revision ?? book.revision });
  }
  function changeSeat(c?: Companion) {
    const next = structuredClone(preset);
    next.slots[seat] = c?.id ?? null;
    edit(next);
    if (c && !slots[seat] && next.slots.includes(null))
      setSeat(firstOpen(next));
    if (c)
      requestAnimationFrame(() =>
        editor.current?.scrollIntoView({ block: 'nearest' }),
      );
  }
  function open(i: number) {
    setIndex(i);
    setDraft(undefined);
    setRenaming(false);
    setSeat(firstOpen(book.presets[i]));
  }
  async function submit<T>(
    path: string,
    payload:
      Omit<AssistantPurchase, 'requestId'> | Omit<AssistantSave, 'requestId'>,
  ) {
    if (lock.current) throw new Error('操作正在进行');
    const key = JSON.stringify([path, payload]);
    if (attempt.current?.key !== key)
      attempt.current = { key, requestId: crypto.randomUUID() };
    lock.current = true;
    setBusy(true);
    try {
      const result = await mutate<T>(
        apiFetch(`/api/assistants/${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            requestId: attempt.current.requestId,
          }),
        }),
      );
      attempt.current = null;
      return result;
    } catch (e) {
      await reload();
      throw e;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function save(activate: boolean) {
    try {
      const next = await submit<AssistantBook>('preset', {
        expectedRevision: book.revision,
        index,
        preset,
        activate,
      });
      update({ ...directory, book: next });
      setDraft(undefined);
      setRenaming(false);
      add({
        type: 'success',
        title: activate ? '已启用' + next.presets[index].name : '阵容已保存',
      });
      await reload();
    } catch (e) {
      add({
        type: 'danger',
        title: e instanceof Error ? e.message : '保存失败',
      });
    }
  }
  async function purchase(c: Companion) {
    if (c.price === null || stale) throw new Error('请刷新道友录');
    const result = await submit<{ reputation: number }>('purchase', {
      id: c.id,
      expectedPrice: c.price,
    });
    update({
      ...directory,
      reputation: result.reputation,
      characters: characters.map((other) =>
        other.id === c.id
          ? { ...other, price: null, owned: true, available: true }
          : other,
      ),
    });
    add({ type: 'success', title: `已结识${c.name}` });
    await reload();
  }
  return (
    <div className="space-y-4">
      <section ref={editor} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h2 className="font-semibold">
            {draft ? '未保存' : index === book.active ? '当前阵容' : '预览阵容'}{' '}
            · {preset.name}
          </h2>
          <div>
            <Button
              disabled={disabled}
              variant="secondary"
              onClick={() => setRenaming(!renaming)}
            >
              {renaming ? '收起' : '改名'}
            </Button>
            <Button
              disabled={disabled || !slots.some(Boolean)}
              variant="secondary"
              onClick={() => {
                edit({ ...preset, slots: empty() });
                setSeat(0);
              }}
            >
              独行
            </Button>
          </div>
        </div>
        <OptionStrip
          label="阵容预设"
          value={String(index)}
          disabled={busy || !!draft}
          options={book.presets.map((p, i) => ({
            value: String(i),
            label: p.name + (i === book.active ? ' · 使用中' : ''),
          }))}
          onValueChange={(v) => open(Number(v))}
        />
        {renaming && (
          <Input
            aria-label="阵容名称"
            value={preset.name}
            maxLength={12}
            disabled={disabled}
            onChange={(e) => edit({ ...preset, name: e.target.value })}
          />
        )}
        <div className="grid grid-cols-4 gap-1.5 text-center sm:gap-3">
          <div className="self-center">
            <div className="truncate font-semibold" title={name}>
              {name}
            </div>
            <span className="text-ink-secondary text-xs">本人</span>
          </div>
          {lineup.map((c, i) => (
            <ChoiceButton
              key={i}
              className="min-w-0 px-0.5"
              pressed={seat === i}
              disabled={busy}
              aria-label={`第${'一二三'[i]}席 ${c?.name ?? '空席'}`}
              onPressedChange={() => setSeat(i)}
            >
              <span className="block truncate font-semibold">
                {c?.name ?? (slots[i] ? '不可用' : '＋ 邀请')}
              </span>
              <span className="block text-xs">
                {slots[i] && !c?.available ? (
                  <span className="text-crimson">已失效</span>
                ) : c ? (
                  roles[c.role]
                ) : (
                  `第${'一二三'[i]}席`
                )}
              </span>
            </ChoiceButton>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
          <span className="text-ink-secondary">
            首发灵兽 · {beast}（不占席）
          </span>
          {slots[seat] && (
            <Button disabled={disabled} onClick={() => changeSeat()}>
              撤下{lineup[seat]?.name}
            </Button>
          )}
        </div>
        {renaming && !preset.name.trim() && (
          <p className="text-crimson text-sm">请填写阵容名称。</p>
        )}
        {expired && (
          <p className="text-crimson text-sm">
            失效席位须更换或撤下，也可在详情中永久结识。
          </p>
        )}
        {conflict && (
          <p role="alert" className="text-crimson text-sm">
            其他设备已更新阵容，请放弃草稿后重新选择。
          </p>
        )}
        {editing && (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="primary"
              disabled={disabled || expired || !preset.name.trim()}
              onClick={() => void save(true)}
            >
              {index === book.active
                ? '保存阵容'
                : draft
                  ? '保存并启用'
                  : '启用阵容'}
            </Button>
            {index !== book.active && draft && (
              <Button
                disabled={disabled || expired || !preset.name.trim()}
                onClick={() => void save(false)}
              >
                仅保存
              </Button>
            )}
            <Button
              disabled={busy}
              variant="secondary"
              onClick={() => open(book.active)}
            >
              {draft ? '放弃草稿' : '返回当前阵容'}
            </Button>
          </div>
        )}
      </section>
      {team.length === 3 && !team.every((c, i) => slots[i] === c.id) && (
        <section className="border-ink/15 border-y py-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <h2 className="font-semibold">推荐同行</h2>
            <Button
              disabled={disabled}
              variant={slots.every((id) => !id) ? 'primary' : 'default'}
              onClick={() => {
                edit({
                  ...preset,
                  slots: [team[0].id, team[1].id, team[2].id],
                });
                setSeat(0);
              }}
            >
              采用推荐
            </Button>
          </div>
          <p className="text-sm leading-6">
            {team.map((c) => `${c.name}·${roles[c.role]}`).join('　')}
          </p>
          <p className="text-ink-secondary text-sm leading-6">
            {sect === 'daleiyin'
              ? '你负责护持，队友点杀、群攻并牵制对手。'
              : sect === 'bailu'
                ? '你牵制对手，队友补足伤害与治疗。'
                : '补上治疗与救援，再配单体追击和群攻。'}
            无需消耗声望。
          </p>
        </section>
      )}
      <AssistantRoster
        directory={directory}
        slots={slots}
        seat={seat}
        busy={disabled}
        expires={expires}
        onSelect={changeSeat}
        onPurchase={purchase}
      />
    </div>
  );
}
