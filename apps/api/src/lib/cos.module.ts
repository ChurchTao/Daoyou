import { Inject, Injectable, Module } from '@nestjs/common';
import { AppConfigService } from '@server/config/app-config.service.js';
import COS from 'cos-nodejs-sdk-v5';

@Injectable()
export class CosStorage {
  private readonly sdk?: COS;
  private readonly bucket: string;
  private readonly region: string;
  constructor(@Inject(AppConfigService) config: AppConfigService) {
    this.bucket = config.get('AVATAR_COS_BUCKET') ?? '';
    this.region = config.get('AVATAR_COS_REGION') ?? '';
    const SecretId = config.get('AVATAR_COS_SECRET_ID');
    const SecretKey = config.get('AVATAR_COS_SECRET_KEY');
    if (this.bucket && this.region && SecretId && SecretKey)
      this.sdk = new COS({ SecretId, SecretKey, Timeout: 15000 });
  }
  get configured() {
    return !!this.sdk;
  }
  get client() {
    if (!this.sdk) throw new Error('COS storage is not configured');
    return this.sdk;
  }
  object(Key: string) {
    return { Bucket: this.bucket, Region: this.region, Key };
  }
}

@Module({ providers: [CosStorage], exports: [CosStorage] })
export class CosModule {}
