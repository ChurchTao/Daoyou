import type { AvatarSize } from '@daoyou/contracts/player/avatar';
import { Inject, Injectable } from '@nestjs/common';
import { CosStorage } from '@server/lib/cos.module.js';
import { createHash } from 'node:crypto';

@Injectable()
export class AvatarStorageService {
  constructor(@Inject(CosStorage) private readonly storage: CosStorage) {}

  get configured() {
    return this.storage.configured;
  }

  private object(id: string, size: AvatarSize) {
    return this.storage.object(`avatars/${id}/${size}.webp`);
  }

  async save(id: string, size: AvatarSize, body: Buffer, retry: boolean) {
    const client = this.storage.client;
    const object = this.object(id, size);
    const digest = createHash('md5').update(body);
    const contentMD5 = digest.copy().digest('base64');
    const etag = digest.digest('hex');
    if (retry) {
      const existing = await client.headObject(object).catch(() => undefined);
      if (
        existing?.headers?.etag === `"${etag}"` &&
        Number(existing.headers['content-length']) === body.length
      )
        return;
    }
    await client.putObject({
      ...object,
      Body: body,
      ContentLength: body.length,
      Headers: { 'Content-MD5': contentMD5 },
      ContentType: 'image/webp',
      ContentDisposition: 'inline',
    });
    const result = await client.headObject(object);
    if (Number(result.headers?.['content-length']) !== body.length) {
      throw new Error('Stored avatar has an unexpected length');
    }
  }

  async remove(id: string, size: AvatarSize) {
    await this.storage.client.deleteObject(this.object(id, size));
  }
}
