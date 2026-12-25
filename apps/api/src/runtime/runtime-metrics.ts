import { getDatabasePoolStats } from '@server/lib/drizzle/db.js';
import { instanceId } from '@server/lib/instance.js';
import { getNatsSubscriptionStats } from '@server/realtime/infrastructure/natsCorePubSub.js';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { getHeapSpaceStatistics, getHeapStatistics } from 'node:v8';
import type { RequestWorkService } from '../http/request-work.service.js';

export function startRuntimeMetrics(work: RequestWorkService) {
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  const sample = () => {
    const oldSpace = getHeapSpaceStatistics().find(
      (space) => space.space_name === 'old_space',
    );
    console.info('[runtime-metrics]', JSON.stringify({
      at: new Date().toISOString(),
      instanceId,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryBytes: {
        ...process.memoryUsage(),
        oldSpaceUsed: oldSpace?.space_used_size,
        heapLimit: getHeapStatistics().heap_size_limit,
      },
      eventLoopP99Ms: delay.count ? Math.round(delay.percentile(99) / 1e6) : null,
      http: work.takeMetrics(),
      database: getDatabasePoolStats(),
      subscriptions: getNatsSubscriptionStats(),
    }));
    delay.reset();
  };
  sample();
  const timer = setInterval(sample, 60_000);
  timer.unref();
  return () => {
    clearInterval(timer);
    delay.disable();
  };
}
