import { apiFetch } from '@app/lib/api/fetch';
import type {
  TradeAction,
  TradeEdit,
  TradeView,
} from '@daoyou/contracts/trades';

export class ActiveTradesExhausted extends Error {
  constructor(readonly talismanCount: number) {
    super('今日主动交易次数已用尽');
  }
}

export async function writeTrade(
  path: string,
  body: object,
  method = 'POST',
): Promise<TradeView> {
  const response = await apiFetch('/api/trades' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (response.status === 409 && result.code === 'ACTIVE_TRADES_EXHAUSTED')
    throw new ActiveTradesExhausted(result.talismanCount);
  if (!response.ok)
    throw new Error(result.message ?? result.error ?? '交易操作未完成');
  return result;
}
export async function markTradeInvitesRead(ids: string[]) {
  const response = await apiFetch('/api/trades/invitations/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  if (!response.ok) throw new Error('未能更新交易申请的已读状态');
}
export function actOnTrade(
  view: Pick<TradeView, 'id' | 'offerRevision'>,
  action: TradeAction['action'],
) {
  return writeTrade('/' + view.id + '/actions', {
    requestId: crypto.randomUUID(),
    offerRevision: view.offerRevision,
    action,
  } satisfies TradeAction);
}
export function editOffer(view: TradeView, offer: TradeEdit['offer']) {
  return writeTrade(
    '/' + view.id + '/offer',
    {
      requestId: crypto.randomUUID(),
      offerRevision: view.offerRevision,
      offer,
    } satisfies TradeEdit,
    'PUT',
  );
}
