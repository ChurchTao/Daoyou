import { Module } from '@nestjs/common';
import { AuthModule } from '@server/auth/auth.module.js';
import { DatabaseModule } from '@server/database/database.module.js';
import { PresenceModule } from '@server/presence/presence.module.js';
import { TradesController } from './trades.controller.js';
import { TradesService } from './trades.service.js';
@Module({
  imports: [AuthModule, DatabaseModule, PresenceModule],
  controllers: [TradesController],
  providers: [TradesService],
})
export class TradesModule {}
