import { Module } from '@nestjs/common';
import { DatabaseModule } from '@server/database/database.module.js';
import { AssistantsController } from './assistants.controller.js';
import { AssistantsService } from './assistants.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AssistantsController],
  providers: [AssistantsService],
})
export class AssistantsModule {}
