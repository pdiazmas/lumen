import { SupportContactSchema, type SupportContact, type SupportContacted } from '@lumen/contracts';
import type { Support } from '@lumen/support';
import { Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { perHourByIp } from '../http/routes';
import { SUPPORT } from '../moderation/tokens';
import { Public } from '../security/decorators';
import { ZodBody } from '../security/validation';

/** Escribir a soporte sin sesión: quien no puede entrar es quien más lo necesita (USO-05). */
@Controller('v1/support/contact')
export class SupportContactController {
  constructor(@Inject(SUPPORT) private readonly support: Support) {}

  @Public()
  @Post()
  @HttpCode(201)
  @Throttle(perHourByIp(5))
  contact(@ZodBody(SupportContactSchema) body: SupportContact): Promise<SupportContacted> {
    return this.support.cases.contact(body);
  }
}
