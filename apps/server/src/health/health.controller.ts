import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { HealthResponse } from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import { databasesReady } from '../database';
import { VERSION } from '../observability/version';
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
      version: VERSION,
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
