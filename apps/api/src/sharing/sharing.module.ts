import { Module } from '@nestjs/common';
import { DatabaseModule } from '@server/database/database.module.js';
import { CosModule } from '@server/lib/cos.module.js';
import { ShareStorage } from './share-storage.js';
import { SharingController } from './sharing.controller.js';
import { SharingService } from './sharing.service.js';

@Module({
  imports: [CosModule, DatabaseModule],
  controllers: [SharingController],
  providers: [SharingService, ShareStorage],
})
export class SharingModule {}
