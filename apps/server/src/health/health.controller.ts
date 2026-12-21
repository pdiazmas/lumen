import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { HealthResponse } from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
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
      version: process.env.npm_package_version ?? '0.0.0',
      pillars: [...this.flags.compiledPillars],
    };
  }
}
