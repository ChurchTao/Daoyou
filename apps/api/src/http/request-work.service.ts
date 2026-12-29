import { Injectable } from '@nestjs/common';
import { createHistogram } from 'node:perf_hooks';

/** Keep dependencies alive until handlers finish, including after client aborts. */
@Injectable()
export class RequestWorkService {
  private readonly pending = new Set<Promise<void>>();

  private readonly durations = createHistogram();
  private serverErrors = 0;
  private draining = false;

  get isDraining() {
    return this.draining;
  }

  startDraining() {
    this.draining = true;
  }

  recordResponse(durationMs: number, status: number) {
    this.durations.record(Math.max(1, durationMs));
    if (status >= 500) this.serverErrors++;
  }

  takeMetrics() {
    const { count } = this.durations;
    const metrics = {
      pendingWork: this.pending.size,
      responses: count,
      serverErrors: this.serverErrors,
      p95Ms: count ? this.durations.percentile(95) : null,
      p99Ms: count ? this.durations.percentile(99) : null,
    };
    this.durations.reset();
    this.serverErrors = 0;
    return metrics;
  }

  begin(): () => void {
    let resolve!: () => void;
    const work = new Promise<void>((done) => {
      resolve = done;
    });
    this.pending.add(work);
    return () => {
      this.pending.delete(work);
      resolve();
    };
  }

  async drain(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }
}
