import type { useSectContextQuery } from './sectContext';
export {
  useSectContextQuery,
  useActiveSectContextQuery,
  getSectDefinition,
  membershipState,
} from './sectContext';
import { apiFetch } from '@app/lib/api/fetch';
import {
  sectConstructionMemberResource,
  sectContributionRankingResource,
  sectInfrastructureResource,
  sectMembersResource,
  sectShopResource,
  sectTasksResource,
  type SectMembersParams,
} from '@app/lib/resources/definitions';
import {
  useResource,
  useSingletonResource,
  type ResourceQuery,
} from '@app/lib/resources/hooks';
import { getSectPresentation } from '@app/lib/sect/sectPresentation';
import {
  SectPromotionEvaluationDataSchema,
  SectStipendDataSchema,
} from '@daoyou/contracts/sect';
import {
  resolveSectBenefitSnapshot,
  resolveSectPresentation,
  type ResolvedSectPresentation,
} from '@daoyou/game-rules/sect-organization';
import { productionSectRuntime } from '@daoyou/game-rules/sect-organization/production';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { z } from 'zod';

export function useSectInfrastructureQuery() {
  return useSingletonResource(sectInfrastructureResource);
}

export function useSectTasksQuery(enabled = true) {
  return useSingletonResource(sectTasksResource, enabled);
}

export function useSectStipendQuery(enabled = true) {
  return useSectInteractionQuery(
    '/api/sects/current/stipend',
    SectStipendDataSchema,
    enabled,
  );
}

export function useSectPromotionEvaluationQuery(enabled = true) {
  return useSectInteractionQuery(
    '/api/sects/current/promotion-evaluation',
    SectPromotionEvaluationDataSchema,
    enabled,
  );
}

export function useSectShopQuery() {
  return useSingletonResource(sectShopResource);
}

export function useSectConstructionMemberQuery() {
  const query = useSingletonResource(sectConstructionMemberResource);
  const { data, invalidate, reload } = query;
  const dateKey = getShanghaiDateKey();
  useEffect(() => {
    if (data && data.dateKey !== dateKey) void reload();
    const timer = window.setTimeout(() => {
      invalidate();
      void reload();
    }, millisecondsUntilShanghaiMidnight());
    return () => window.clearTimeout(timer);
  }, [data, dateKey, invalidate, reload]);
  return query;
}

export function useSectContributionRankingQuery(enabled = true) {
  return useSingletonResource(sectContributionRankingResource, enabled);
}

export function useSectMembersQuery(params: SectMembersParams, enabled = true) {
  return useResource(sectMembersResource, params, enabled);
}

function getShanghaiDateKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function millisecondsUntilShanghaiMidnight(now = new Date()): number {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1_000);
  const nextMidnight =
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate() + 1,
    ) -
    8 * 60 * 60 * 1_000;
  return Math.max(1_000, nextMidnight - now.getTime());
}

export function resolveSectBenefits(
  context: NonNullable<ReturnType<typeof useSectContextQuery>['data']>,
  infrastructure: NonNullable<
    ReturnType<typeof useSectInfrastructureQuery>['data']
  >,
) {
  const module = productionSectRuntime.registry.require(context.sectId);
  const levels = new Map(
    infrastructure.facilities.map((facility) => [facility.key, facility.level]),
  );
  return resolveSectBenefitSnapshot(
    module.organization,
    context.discipleRank,
    levels,
  );
}

export function getSectPresentationForContext(
  context: { sectId: string } | undefined,
): ResolvedSectPresentation {
  return context?.sectId
    ? getSectPresentation(context.sectId)
    : resolveSectPresentation('standard');
}

function useSectInteractionQuery<T>(
  endpoint: string,
  schema: z.ZodType<T>,
  enabled: boolean,
): ResourceQuery<T> {
  const [snapshot, setSnapshot] = useState<{
    status: ResourceQuery<T>['status'];
    data?: T;
    error?: string;
  }>({ status: 'idle' });
  const controllerRef = useRef<AbortController | undefined>(undefined);
  const requestSequenceRef = useRef(0);
  const load = useCallback(async () => {
    if (!enabled) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    const sequence = requestSequenceRef.current + 1;
    requestSequenceRef.current = sequence;
    controllerRef.current = controller;
    setSnapshot((current) => ({
      ...current,
      status: current.data === undefined ? 'loading' : 'stale',
      error: undefined,
    }));
    try {
      const response = await apiFetch(endpoint, { signal: controller.signal });
      const json = (await response.json()) as
        { success: true; data: unknown } | { success: false; error: string };
      if (!response.ok || !json.success) {
        throw new Error(
          'error' in json ? json.error : `HTTP ${response.status}`,
        );
      }
      if (
        controller.signal.aborted ||
        sequence !== requestSequenceRef.current
      ) {
        return;
      }
      setSnapshot({ status: 'ready', data: schema.parse(json.data) });
    } catch (error) {
      if (
        controller.signal.aborted ||
        sequence !== requestSequenceRef.current
      ) {
        return;
      }
      setSnapshot((current) => ({
        ...current,
        status: current.data === undefined ? 'error' : 'stale',
        error: error instanceof Error ? error.message : '宗门信息读取失败',
      }));
    }
  }, [enabled, endpoint, schema]);

  useEffect(() => {
    if (!enabled) {
      controllerRef.current?.abort();
      setSnapshot({ status: 'idle' });
      return;
    }
    void load();
    return () => controllerRef.current?.abort();
  }, [enabled, load]);

  return useMemo(
    () => ({
      ...snapshot,
      version: 0,
      isRefreshing: snapshot.status === 'stale',
      loading: snapshot.status === 'idle' || snapshot.status === 'loading',
      reload: load,
      retry: load,
      invalidate: () =>
        setSnapshot((current) => ({ ...current, status: 'stale' })),
      setData: (data: T) => setSnapshot({ status: 'ready', data }),
    }),
    [load, snapshot],
  );
}
