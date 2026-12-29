import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Input } from '@app/components/design-system/input';
import { OptionStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import { MailAttachmentsSchema } from '@daoyou/game-rules/mail';
import { useEffect, useState } from 'react';
import { AdminList } from '../../_components/AdminList';
import { RewardSelectionPreview } from '../../_components/RewardSelectionEditor';
import type { RewardSelectionDraft } from '../../_components/RewardSelectionEditor.helpers';

interface RedeemCodeItem {
  id: string;
  code: string;
  rewardSummary: string[];
  rewardSource?: 'snapshot' | 'expired_legacy' | 'broken_snapshot';
  status: 'active' | 'disabled';
  rewardPresetId?: string;
  rewardAttachments?: unknown[] | null;
  totalLimit: number | null;
  claimedCount: number;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
}

function RewardPreview({ item }: { item: RedeemCodeItem }) {
  const parsed = MailAttachmentsSchema.safeParse(item.rewardAttachments);
  if (!parsed.success)
    return (
      <p className="text-ink-secondary text-sm">
        {item.rewardSummary.join('、') || '奖励数据不可用'}
      </p>
    );
  const current: RewardSelectionDraft[] = [];
  const historical: string[] = [];
  for (const attachment of parsed.data) {
    if (attachment.type === 'inventory_v1')
      current.push({
        type: 'inventory_v1',
        inventory: attachment.inventory,
        quantity: String(attachment.quantity),
      });
    else if (
      attachment.type === 'spirit_stones' ||
      attachment.type === 'reputation'
    )
      current.push({
        type: attachment.type,
        quantity: String(attachment.quantity),
      });
    else historical.push(`${attachment.name} ×${attachment.quantity}`);
  }
  return (
    <div className="space-y-3">
      {current.length > 0 && <RewardSelectionPreview value={current} />}
      {historical.length > 0 && (
        <p className="text-ink-secondary text-sm">
          历史附件：{historical.join('、')}
        </p>
      )}
    </div>
  );
}
const formatTime = (value: string | null) =>
  value ? new Date(value).toLocaleString() : '—';
function statusLabel(item: RedeemCodeItem) {
  if (item.status === 'disabled') return '已停用';
  if (item.rewardSource === 'broken_snapshot') return '奖励异常';
  if (item.rewardSource === 'expired_legacy') return '旧版已失效';
  if (item.endsAt && new Date(item.endsAt).getTime() <= Date.now())
    return '已过期';
  if (item.totalLimit !== null && item.claimedCount >= item.totalLimit)
    return '已领完';
  if (item.startsAt && new Date(item.startsAt).getTime() > Date.now())
    return '未生效';
  return '可领取';
}
export function RedeemCodesTable() {
  const { add: addToast } = Toast.useToastManager();
  const [status, setStatus] = useState('all');
  const [loadError, setLoadError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<RedeemCodeItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const selected = items.find((item) => item.id === selectedId);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const params = new URLSearchParams();
        if (status !== 'all') params.set('status', status);
        const res = await apiFetch(`/api/admin/redeem-codes?${params}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? '加载兑换码失败');
        if (!controller.signal.aborted) setItems(data.redeemCodes ?? []);
      } catch (e) {
        if (!controller.signal.aborted)
          setLoadError(e instanceof Error ? e.message : '加载兑换码失败');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [status, revision]);
  const toggleStatus = async (item: RedeemCodeItem) => {
    setDetailError('');
    setPending(true);
    try {
      const res = await apiFetch(`/api/admin/redeem-codes/${item.id}/toggle`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? '切换状态失败');
      addToast({
        title: item.status === 'active' ? '兑换码已停用' : '兑换码已启用',
        type: 'success',
      });
      setSelectedId(null);
      setRevision((v) => v + 1);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : '切换状态失败');
    } finally {
      setConfirm(false);
      setPending(false);
    }
  };
  const filtered = items.filter((item) =>
    item.code.toLowerCase().includes(query.toLowerCase()),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / 12));
  const currentPage = Math.min(page, totalPages);
  function refresh() {
    setRevision((v) => v + 1);
  }
  function reset() {
    setQuery('');
    setStatus('all');
    setPage(1);
  }
  const action = selected?.status === 'active' ? '停用' : '启用';
  return (
    <div className="space-y-4">
      <OptionStrip
        label="启用状态"
        value={status}
        options={[
          { value: 'all', label: '全部' },
          { value: 'active', label: '已启用' },
          { value: 'disabled', label: '已停用' },
        ]}
        onValueChange={(value) => {
          setStatus(value);
          setPage(1);
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 sm:max-w-80">
          <Input
            size="sm"
            type="search"
            aria-label="搜索兑换码"
            placeholder="搜索兑换码…"
            value={query}
            onValueChange={(v) => {
              setQuery(v);
              setPage(1);
            }}
          />
        </div>
        <Button variant="secondary" onClick={reset}>
          重置
        </Button>
        <Button className="ml-auto" onClick={refresh}>
          刷新
        </Button>
      </div>
      <AdminList
        label="兑换码"
        loading={loading}
        error={loadError}
        retry={refresh}
        reset={query || status !== 'all' ? reset : undefined}
        total={filtered.length}
        page={currentPage}
        pages={totalPages}
        onPageChange={setPage}
        headings={
          <>
            <th>兑换码</th>
            <th className="w-28">领取状态</th>
            <th className="w-1/5">已领 / 名额</th>
            <th className="w-1/4">结束时间</th>
            <th className="w-20">操作</th>
          </>
        }
      >
        {filtered
          .slice((currentPage - 1) * 12, currentPage * 12)
          .map((item) => (
            <tr key={item.id} className="max-md:grid-cols-[minmax(0,1fr)_auto]">
              <td className="font-mono font-semibold break-all max-md:col-span-full">
                {item.code}
              </td>
              <td>
                <StatusLabel>{statusLabel(item)}</StatusLabel>
              </td>
              <td className="font-mono max-md:text-right">
                {item.claimedCount} / {item.totalLimit ?? '不限'}
              </td>
              <td className="text-ink-secondary font-mono">
                {item.endsAt ? (
                  <>
                    <span className="md:hidden">有效至 </span>
                    {formatTime(item.endsAt)}
                  </>
                ) : (
                  '长期有效'
                )}
              </td>
              <td className="max-md:text-right">
                <Button
                  aria-label={`查看兑换码：${item.code}`}
                  onClick={() => {
                    setDetailError('');
                    setCopiedCode('');
                    setSelectedId(item.id);
                  }}
                >
                  查看
                </Button>
              </td>
            </tr>
          ))}
      </AdminList>
      {selected && (
        <Drawer.Root
          open
          busy={pending}
          onOpenChange={(open) => {
            if (!open) setSelectedId(null);
          }}
        >
          <Drawer.Surface
            title="兑换码详情"
            size="md"
            footer={
              <>
                {detailError && (
                  <p role="alert" className="text-crimson text-sm">
                    {detailError}
                  </p>
                )}
                <DialogActions>
                  <Button
                    disabled={pending}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(selected.code);
                        setCopiedCode(selected.code);
                      } catch {
                        setDetailError('复制失败，请手动复制');
                      }
                    }}
                  >
                    {copiedCode === selected.code ? '已复制' : '复制兑换码'}
                  </Button>
                  <Button loading={pending} onClick={() => setConfirm(true)}>
                    {action}兑换码
                  </Button>
                </DialogActions>
              </>
            }
          >
            <div className="space-y-6">
              <div>
                <p className="font-mono text-xl break-all">{selected.code}</p>
                <p className="text-ink-secondary mt-2 text-sm">
                  {statusLabel(selected)} · 已领取 {selected.claimedCount} /{' '}
                  {selected.totalLimit ?? '不限'}
                </p>
              </div>
              <section className="space-y-3">
                <h4 className="text-sm font-semibold">兑换奖励</h4>
                <RewardPreview item={selected} />
              </section>
              <dl className="border-ink/10 grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 border-t pt-4 text-sm">
                <dt className="text-ink-secondary">生效时间</dt>
                <dd>
                  {selected.startsAt
                    ? formatTime(selected.startsAt)
                    : '立即生效'}
                </dd>
                <dt className="text-ink-secondary">结束时间</dt>
                <dd>
                  {selected.endsAt ? formatTime(selected.endsAt) : '长期有效'}
                </dd>
                <dt className="text-ink-secondary">创建时间</dt>
                <dd>{formatTime(selected.createdAt)}</dd>
              </dl>
            </div>

            <AlertDialog.Root
              open={confirm}
              busy={pending}
              onOpenChange={setConfirm}
            >
              <AlertDialog.Surface
                title={`确认${action}兑换码？`}
                footer={
                  <DialogActions>
                    <AlertDialog.Close render={<Button variant="secondary" />}>
                      取消
                    </AlertDialog.Close>
                    <Button
                      variant="primary"
                      loading={pending}
                      onClick={() => void toggleStatus(selected)}
                    >
                      确认{action}
                    </Button>
                  </DialogActions>
                }
              >
                <p className="font-mono break-all">{selected.code}</p>
                <p>
                  {selected.status === 'active'
                    ? '停用后玩家将无法继续领取，已领取的奖励不受影响。'
                    : '启用后，符合有效期、名额和奖励条件的兑换码将恢复领取。'}
                </p>
              </AlertDialog.Surface>
            </AlertDialog.Root>
          </Drawer.Surface>
        </Drawer.Root>
      )}
    </div>
  );
}
