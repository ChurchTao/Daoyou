import { Inject, Injectable } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { publishScheduledBackgroundCommand } from '@server/lib/mq/backgroundCommandPublisher.js';
import { PresenceHistoryService } from '@server/presence/presence-history.service.js';
import { BACKGROUND_SCHEDULES } from '@server/runtime/jobs/schedules.js';
import { CronJob } from 'cron';
import { AppConfigService } from '../config/app-config.service.js';

@Injectable()
export class CronService {
  constructor(
    @Inject(AppConfigService) private readonly config: AppConfigService,
    @Inject(SchedulerRegistry) private readonly scheduler: SchedulerRegistry,
    @Inject(PresenceHistoryService)
    private readonly presenceHistory: PresenceHistoryService,
  ) {}

  start(): void {
    const presenceSampling = CronJob.from({
      cronTime: '0 * * * * *',
      onTick: async () => {
        try {
          await this.presenceHistory.sample();
        } catch (error) {
          console.warn('[cron] online presence sample failed', error);
        }
      },
      start: false,
      timeZone: 'UTC',
      waitForCompletion: true,
    });
    this.scheduler.addCronJob('online-presence-sampling', presenceSampling);
    presenceSampling.start();

    if (this.config.get('NODE_ENV') !== 'production') return;
    for (const { type, expression, name } of BACKGROUND_SCHEDULES) {
      const job = CronJob.from({
        cronTime: expression,
        onTick: async () => {
          try {
            await publishScheduledBackgroundCommand(type);
          } catch (error) {
            console.error(`[cron] publish ${type} failed`, error);
          }
        },
        start: false,
        timeZone: 'UTC',
        waitForCompletion: true,
      });
      // One command can have several distinct schedules.
      this.scheduler.addCronJob(name ?? type, job);
      job.start();
    }
  }

  async stop(): Promise<void> {
    await Promise.all(
      [...this.scheduler.getCronJobs().values()].map((job) => job.stop()),
    );
  }
}
