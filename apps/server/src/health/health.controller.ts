import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { HealthResponse } from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import { databasesReady } from '../database';
import { Public } from '../security/decorators';

@Controller('v1/health')
export class HealthController {
  constructor(private readonly flags: FlagService) {}

  /** Pública: comprobación de vida para docker compose y el orquestador. */
  @Public()
  @SkipThrottle()
  @Get()
  get(): HealthResponse {
    return {
      status: 'ok',
      // El cambio desplegado, que Render dice solo.
      version: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? 'desarrollo',
      pillars: [...this.flags.compiledPillars],
    };
  }

  /**
   * ¿Puede atender a alguien? A diferencia de la de vida, pregunta a las bases. No sirve para decidir
   * un reinicio: reiniciar no arregla una base caída.
   */
  @Public()
  @Get('ready')
  async ready(): Promise<HealthResponse> {
    if (!(await databasesReady())) throw new ServiceUnavailableException();
    return this.get();
  }
}
