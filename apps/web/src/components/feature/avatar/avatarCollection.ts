import { apiFetch } from '@app/lib/api/fetch';
import { invalidateCachedRequest } from '@app/lib/client/requestCache';
import { useResourceMutation } from '@app/lib/resources/mutations';
import type {
  AvatarCollectionScope,
  AvatarCollectionView,
  AvatarEquipResult,
  AvatarJobView,
} from '@daoyou/contracts/player/avatar';
import { useEffect, useRef, useState } from 'react';

export const AVATAR_API = '/api/cultivator/avatars';

async function readCollection(
  scope: AvatarCollectionScope,
  signal?: AbortSignal,
  before?: string,
) {
  const params = new URLSearchParams();
  if (scope === 'trash') params.set('view', scope);
  if (before) params.set('before', before);
  const query = params.size ? `?${params}` : '';
  const response = await apiFetch(`${AVATAR_API}${query}`, { signal });
  if (!response.ok) throw new Error('暂时无法读取头像收藏');
  const body = (await response.json()) as { data: AvatarCollectionView };
  return body.data;
}

export function isAvatarJobPending(job?: AvatarJobView | null) {
  return (
    job?.status === 'queued' ||
    job?.status === 'generating' ||
    job?.status === 'processing'
  );
}

export function useAvatarCollection({
  followJob = false,
  scope = 'collection',
}: { followJob?: boolean; scope?: AvatarCollectionScope } = {}) {
  const [loadedScope, setLoadedScope] = useState(scope);
  const [view, setView] = useState<AvatarCollectionView>();
  const [extra, setExtra] =
    useState<Pick<AvatarCollectionView, 'avatars' | 'nextCursor'>>();
  const [error, setError] = useState('');
  const [paging, setPaging] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [observedJobId, setObservedJobId] = useState<string>();
  const pageRequest = useRef<AbortController>(null);

  if (loadedScope !== scope) {
    setLoadedScope(scope);
    setView(undefined);
    setExtra(undefined);
    setError('');
    setPaging(false);
  }

  useEffect(() => () => pageRequest.current?.abort(), [scope]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let following = followJob;

    async function poll() {
      try {
        const current = await readCollection(scope, controller.signal);
        if (controller.signal.aborted) return;
        setView(current);
        setError('');
        const job = current.latestJob;
        if (followJob && job && isAvatarJobPending(job))
          setObservedJobId(job.id);
        following =
          followJob &&
          (isAvatarJobPending(job) ||
            (job?.status === 'failed' && !job.refundLocation));
        if (following) timer = window.setTimeout(() => void poll(), 2_500);
      } catch (reason) {
        if (controller.signal.aborted) return;
        setError(
          reason instanceof Error ? reason.message : '暂时无法读取头像收藏',
        );
        if (following) timer = window.setTimeout(() => void poll(), 5_000);
      }
    }

    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [followJob, refresh, scope]);

  const nextCursor = extra ? extra.nextCursor : view?.nextCursor;
  const knownIds = new Set(view?.avatars.map((entry) => entry.id));
  const avatars = extra
    ? [
        ...(view?.avatars ?? []),
        ...extra.avatars.filter((entry) => !knownIds.has(entry.id)),
      ]
    : (view?.avatars ?? []);

  async function nextPage() {
    if (!nextCursor || paging) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setPaging(true);
    setError('');
    try {
      const data = await readCollection(scope, controller.signal, nextCursor);
      if (controller.signal.aborted) return;
      setExtra((current) => ({
        avatars: [...(current?.avatars ?? []), ...data.avatars],
        nextCursor: data.nextCursor,
      }));
    } catch {
      if (!controller.signal.aborted) setError('暂时无法载入更多头像');
    } finally {
      if (!controller.signal.aborted) setPaging(false);
    }
  }

  return {
    view,
    avatars,
    nextCursor,
    error,
    paging,
    nextPage,
    observedJobId,
    reload: () => setRefresh((value) => value + 1),
    remove: (id: string) => {
      setView(
        (current) =>
          current && {
            ...current,
            avatars: current.avatars.filter((avatar) => avatar.id !== id),
          },
      );
      setExtra(
        (current) =>
          current && {
            ...current,
            avatars: current.avatars.filter((avatar) => avatar.id !== id),
          },
      );
    },
    setLatestJob: (latestJob: AvatarJobView) => {
      setObservedJobId(latestJob.id);
      setView((current) => (current ? { ...current, latestJob } : current));
    },
  };
}

export function useAvatarEquip(cultivatorId: string) {
  const { mutate } = useResourceMutation();
  const [equipping, setEquipping] = useState(false);
  const [equipError, setEquipError] = useState('');

  async function equip(avatarId: string | null) {
    if (equipping) return;
    setEquipping(true);
    setEquipError('');
    try {
      const next = await mutate<AvatarEquipResult>(
        apiFetch(`${AVATAR_API}/active`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ avatarId }),
        }),
      );
      invalidateCachedRequest(`card-settings:${cultivatorId}`);
      return next;
    } catch (reason) {
      setEquipError(
        reason instanceof Error ? reason.message : '暂时无法切换头像',
      );
    } finally {
      setEquipping(false);
    }
  }

  return { equip, equipping, equipError };
}
