import { Controller, Get, Headers } from '@nestjs/common';
import { z } from 'zod';
import { PillarSchema } from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import { Public } from '../security/decorators';

export const EnabledPillarsResponseSchema = z.object({ pillars: z.array(PillarSchema) }).strict();

@Controller('v1/flags')
export class FlagsController {
  constructor(private readonly flags: FlagService) {}

  /** Pública: qué pilares ve la app antes de iniciar sesión (barra de pilares, TRV-01). */
  @Public()
  @Get('pillars')
  pillars(@Headers('x-lumen-city') city?: string): z.infer<typeof EnabledPillarsResponseSchema> {
    const safeCity = city && /^[a-z-]{2,40}$/.test(city) ? city : undefined;
    return { pillars: this.flags.enabledPillars(safeCity ? { city: safeCity } : {}) };
  }
}
