import {
  adminEnemySimulationSchema,
  type AdminEnemySimulationInput,
} from '@daoyou/contracts/admin/enemy-simulator';
import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpException,
  Post,
  UseFilters,
} from '@nestjs/common';
import { ZodError } from 'zod';
import { Access } from '../auth/access.js';
import { apiErrorFilter } from '../http/error-filter.js';
import { JsonBody } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import {
  readEnemySimulatorCatalog,
  simulateEnemies,
} from './enemy-simulator.js';

const EnemySimulatorErrors = apiErrorFilter((error) => {
  if (!(error instanceof ZodError)) return undefined;
  const detail = error.issues
    .map(({ path, message }) =>
      path.length ? `${path.join('.')}：${message}` : message,
    )
    .join('\n');
  return Response.json({ success: false, error: detail }, { status: 400 });
});

@Controller('api/admin/enemy-simulator')
@Access('admin')
@UseFilters(EnemySimulatorErrors)
export class AdminEnemySimulatorController {
  @Get()
  @Header('Cache-Control', 'no-store')
  catalog() {
    return { success: true, data: readEnemySimulatorCatalog() };
  }

  @Post('simulate')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  simulate(
    @JsonBody(
      { fallback: undefined, limit: 64 * 1024 },
      new ZodPipe(adminEnemySimulationSchema),
    )
    input: AdminEnemySimulationInput,
  ) {
    try {
      return { success: true, data: simulateEnemies(input) };
    } catch (error) {
      const message = error instanceof Error ? error.message : '敌人生成失败';
      throw new HttpException({ success: false, error: message }, 400);
    }
  }
}
