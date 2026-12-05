import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { PlayVerificationController } from './play.controller.js';
import { OnlinePlayGuard } from './play.guard.js';
import { PlayVerificationService } from './play.service.js';

@Global()
@Module({
  imports: [DatabaseModule],
  controllers: [PlayVerificationController],
  providers: [PlayVerificationService, OnlinePlayGuard],
  exports: [PlayVerificationService, OnlinePlayGuard],
})
export class PlayVerificationModule {}
