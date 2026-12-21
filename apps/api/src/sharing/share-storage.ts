import { Inject, Injectable } from '@nestjs/common';
import { AppConfigService } from '@server/config/app-config.service.js';
import { CosStorage } from '@server/lib/cos.module.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

@Injectable()
export class ShareStorage {
  private readonly localDir?: string;

  constructor(
    @Inject(CosStorage) private readonly cos: CosStorage,
    @Inject(AppConfigService) config: AppConfigService,
  ) {
    // The local avatar credentials can point at the live bucket. Never publish local player data there.
    if (config.get('APP_ENV') === 'local')
      this.localDir = join(homedir(), '.daoyou', 'local', 'shares', 'v1');
  }

  get configured() {
    return !!this.localDir || this.cos.configured;
  }

  private async read(token: string) {
    if (this.localDir) {
      try {
        return await readFile(join(this.localDir, token + '.json'));
      } catch (error) {
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        )
          return null;
        throw error;
      }
    }
    try {
      const result = await this.cos.client.getObject(
        this.cos.object(`shares/v1/${token}.json`),
      );
      return result.Body;
    } catch (error) {
      const failure = error as { statusCode?: number; code?: string };
      if (failure?.statusCode === 404 && failure.code === 'NoSuchKey')
        return null;
      throw error;
    }
  }

  async verifyOrCreate(token: string, expected: Buffer, canCreate: boolean) {
    let stored = await this.read(token);
    if (stored === null && canCreate) {
      if (this.localDir) {
        await mkdir(this.localDir, { recursive: true, mode: 0o700 });
        await writeFile(join(this.localDir, token + '.json'), expected, {
          flag: 'wx',
          mode: 0o600,
        });
      } else {
        await this.cos.client.putObject({
          ...this.cos.object(`shares/v1/${token}.json`),
          Body: expected,
          ContentLength: expected.length,
          ContentType: 'application/json; charset=utf-8',
          Headers: { 'x-cos-forbid-overwrite': 'true' },
        });
      }
      stored = await this.read(token);
    }
    if (!stored || !expected.equals(stored))
      throw new Error('Snapshot verification failed');
  }
}
