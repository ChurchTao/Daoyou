import { Button } from '@app/components/design-system/button';
import { Drawer } from '@app/components/design-system/drawer';
import { Input } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import { requestAutoShare } from '@app/lib/api/autoStrategy';
import type {
  AutoSharePreview,
  AutoShareResults,
} from '@daoyou/contracts/combat/auto';
import {
  importAutoPlan,
  AUTO_STRATEGY_SLOT_LABELS as labels,
  type AutoPlanV2,
  type AutoStrategySlotIndex as Slot,
} from '@daoyou/game-domain/combat/auto';
import { useState } from 'react';
import { modes, type View } from './combatAutoStrategyPresentation';

const slots = [0, 1, 2] as const;
const titles = { share: '分享战术', preview: '导入战术', manage: '我的分享码' };

type Props = {
  view: View;
  slot: Slot;
  drafts: Partial<Record<Slot, AutoPlanV2>>;
  onImport: (target: Slot, draft: AutoPlanV2) => void;
};

export function AutoShareActions({ view, slot, drafts, onImport }: Props) {
  const toast = Toast.useToastManager();
  const { book } = view;
  const saved = book.slots[slot];
  const base = { pathId: view.pathId, expectedRevision: book.revision };
  const [page, setPage] = useState<keyof typeof titles>();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<AutoSharePreview>();
  const [target, setTarget] = useState<Slot>();
  const [history, setHistory] = useState<AutoShareResults['list']>([]);
  const [revoke, setRevoke] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const destination = target === undefined ? null : book.slots[target];
  const count = Object.keys(destination?.beasts.byInstance ?? {}).length;
  const available = slots.filter((i) => !drafts[i]);
  function open(next: keyof typeof titles) {
    setCode('');
    setError('');
    setPreview(undefined);
    setRevoke(undefined);
    setTarget(available.find((i) => !book.slots[i]));
    setPage(next);
  }
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : '请求失败，请重试');
    } finally {
      setBusy(false);
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.add({ type: 'success', title: '分享码已复制' });
    } catch {
      setError('复制失败，请长按或选中分享码手动复制');
    }
  }
  function manage() {
    open('manage');
    setHistory([]);
    void run(async () => setHistory(await requestAutoShare({ op: 'list' })));
  }
  return (
    <>
      <Button variant="secondary" onClick={() => open('share')}>
        分享战术
      </Button>
      <Button variant="secondary" onClick={() => open('preview')}>
        导入战术
      </Button>
      <Drawer.Root
        open={!!page}
        onOpenChange={(value) => {
          if (!value && !busy) setPage(undefined);
        }}
      >
        <Drawer.Surface
          title={titles[page ?? 'share']}
          footer={
            <div className="space-y-2">
              {error && (
                <p role="alert" className="text-crimson text-sm wrap-anywhere">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2">
                {page === 'share' && (
                  <Button variant="secondary" disabled={busy} onClick={manage}>
                    我的分享码
                  </Button>
                )}
                {page === 'share' &&
                  saved &&
                  !drafts[slot] &&
                  (code ? (
                    <Button variant="primary" onClick={() => copy(code)}>
                      复制分享码
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      disabled={busy}
                      onClick={() =>
                        run(async () =>
                          setCode(
                            (
                              await requestAutoShare({
                                op: 'create',
                                ...base,
                                slot,
                              })
                            ).code,
                          ),
                        )
                      }
                    >
                      生成分享码
                    </Button>
                  ))}
                {page === 'preview' && preview?.snapshot && (
                  <Button
                    variant="primary"
                    disabled={target === undefined || busy}
                    onClick={() => {
                      if (
                        target === undefined ||
                        drafts[target] ||
                        !preview.snapshot
                      )
                        return;
                      onImport(
                        target,
                        importAutoPlan(preview.snapshot, destination),
                      );
                      setPage(undefined);
                    }}
                  >
                    导入草稿
                  </Button>
                )}
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setPage(undefined)}
                >
                  关闭
                </Button>
              </div>
            </div>
          }
        >
          <div className="space-y-3 py-3 wrap-anywhere" aria-busy={busy}>
            {page === 'share' &&
              (!saved || drafts[slot] ? (
                <p>请先保存当前方案，再生成分享码。</p>
              ) : (
                <>
                  <h3 className="font-semibold">{saved.name}</h3>
                  <p>
                    {view.sectName} · {view.pathName}
                  </p>
                  <p>
                    人物 · {modes[saved.character.mode]} ·{' '}
                    <span className="font-mono">
                      {saved.character.rules.length}
                    </span>{' '}
                    条规则
                  </p>
                  <p>
                    灵兽默认 · {modes[saved.beasts.common.mode]} ·{' '}
                    <span className="font-mono">
                      {saved.beasts.common.rules.length}
                    </span>{' '}
                    条规则
                  </p>
                  <p className="text-ink-secondary text-sm">
                    仅同宗门、同流派可导入。分享不含单只灵兽设置，后续修改不会更新已生成的分享码。
                  </p>
                  {code && (
                    <p className="text-teal text-center font-mono text-xl select-all">
                      {code}
                    </p>
                  )}
                </>
              ))}
            {page === 'preview' && (
              <>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Input
                      aria-label="战术分享码"
                      placeholder="DY-XXXX-XXXX"
                      maxLength={20}
                      disabled={busy}
                      value={code}
                      onChange={(e) => {
                        setCode(e.target.value);
                        setPreview(undefined);
                        setError('');
                      }}
                    />
                  </div>
                  <Button
                    disabled={busy || !code.trim()}
                    onClick={() =>
                      run(async () => {
                        setPreview(undefined);
                        if (
                          !/^DY-?[A-Z2-9]{4}-?[A-Z2-9]{4}$/i.test(code.trim())
                        )
                          throw new Error('请输入完整的战术分享码');
                        setPreview(
                          await requestAutoShare({
                            op: 'preview',
                            ...base,
                            code,
                          }),
                        );
                      })
                    }
                  >
                    预览
                  </Button>
                </div>
                {preview && (
                  <>
                    <h3 className="font-semibold">{preview.name}</h3>
                    <p>
                      {preview.sectName} · {preview.pathName}
                    </p>
                    <p>
                      人物{' '}
                      <span className="font-mono">
                        {preview.characterRules}
                      </span>{' '}
                      条规则 · 灵兽默认{' '}
                      <span className="font-mono">{preview.commonRules}</span>{' '}
                      条规则
                    </p>
                    {!preview.snapshot ? (
                      <p className="text-crimson">
                        当前为{view.sectName} · {view.pathName}
                        ，仅同宗门、同流派可导入。
                      </p>
                    ) : (
                      <>
                        {preview.issues.length ? (
                          <div className="text-crimson text-sm">
                            <p>可导入草稿，请修正或移除失效设置后再保存。</p>
                            {[...new Set(preview.issues)].map((issue) => (
                              <p key={issue}>{issue}</p>
                            ))}
                          </div>
                        ) : (
                          <p className="text-teal text-sm">
                            人物与灵兽默认策略均可用
                          </p>
                        )}
                        {available.length > 0 && (
                          <SelectField
                            aria-label="导入位置"
                            value={target === undefined ? '' : String(target)}
                            onValueChange={(value) =>
                              setTarget(
                                available.find((i) => String(i) === value),
                              )
                            }
                          >
                            <SelectOption value="" disabled>
                              选择导入位置
                            </SelectOption>
                            {available.map((i) => (
                              <SelectOption key={i} value={String(i)}>
                                {labels[i]} · {book.slots[i]?.name ?? '空位'}
                              </SelectOption>
                            ))}
                          </SelectField>
                        )}
                        {available.length < 3 && (
                          <p className="text-ink-secondary text-sm">
                            有未保存修改的位置不可导入，请先保存或撤销修改。
                          </p>
                        )}
                        {destination && (
                          <p className="text-crimson text-sm">
                            保存后将替换「{destination.name}
                            」的名称、人物和灵兽默认策略。保留{' '}
                            <span className="font-mono">{count}</span>{' '}
                            只灵兽的单独设置，优先于默认策略。
                          </p>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {page === 'manage' && (
              <>
                {!busy && !history.length && !error && <p>尚未生成分享码。</p>}
                {history.map((item) => (
                  <div
                    key={item.code}
                    className="border-ink/15 space-y-1 border-b pb-2"
                  >
                    <p>
                      {item.name} ·{' '}
                      <span className="text-ink-secondary font-mono text-xs">
                        {new Date(item.createdAt).toLocaleString()}
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-auto font-mono select-all">
                        {item.code}
                      </span>
                      <Button
                        variant="secondary"
                        onClick={() => copy(item.code)}
                      >
                        复制
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() =>
                          setRevoke(
                            revoke === item.code ? undefined : item.code,
                          )
                        }
                      >
                        {revoke === item.code ? '取消' : '撤销分享'}
                      </Button>
                    </div>
                    {revoke === item.code && (
                      <>
                        <p className="text-crimson text-sm">
                          此码将立即失效，已导入的方案不受影响。
                        </p>
                        <Button
                          variant="primary"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await requestAutoShare({
                                op: 'revoke',
                                code: item.code,
                              });
                              setHistory(
                                history.filter((row) => row.code !== item.code),
                              );
                              setRevoke(undefined);
                              toast.add({
                                type: 'success',
                                title: '分享已撤销',
                              });
                            })
                          }
                        >
                          确认撤销
                        </Button>
                      </>
                    )}
                  </div>
                ))}
              </>
            )}
            {busy && <p role="status">处理中…</p>}
          </div>
        </Drawer.Surface>
      </Drawer.Root>
    </>
  );
}
