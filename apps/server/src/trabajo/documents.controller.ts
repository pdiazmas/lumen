import {
  CoverLetterInputSchema,
  CvQuerySchema,
  type CoverLetter,
  type CoverLetterInput,
  type CoverLetterList,
  type CvDocument,
  type CvQuery,
} from '@lumen/contracts';
import type { Trabajo } from '@lumen/trabajo';
import { Controller, Delete, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  CurrentPrincipal,
  IdParam,
  PillarRoute,
  ZodBody,
  ZodQuery,
  perHour,
  type Principal,
} from '../http/pillar';
import { TRABAJO } from './tokens';

const WRITE_THROTTLE = perHour(60);
/** Montar el PDF cuesta más que leer: límite propio. */
const CV_THROTTLE = perHour(30);

/** CV en PDF y cartas de presentación guardadas (TRA-02). Todo es de quien lo pide. */
@Controller('v1/trabajo')
@PillarRoute('trabajo')
export class TrabajoDocumentsController {
  constructor(@Inject(TRABAJO) private readonly trabajo: Trabajo) {}

  @Get('profile/cv')
  @Throttle(CV_THROTTLE)
  cv(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(CvQuerySchema) query: CvQuery,
  ): Promise<CvDocument> {
    return this.trabajo.cv(me.accountId, query.lang);
  }

  @Get('letters')
  async letters(@CurrentPrincipal() me: Principal): Promise<CoverLetterList> {
    return { letters: await this.trabajo.letters.list(me.accountId) };
  }

  @Post('letters')
  @Throttle(WRITE_THROTTLE)
  addLetter(
    @CurrentPrincipal() me: Principal,
    @ZodBody(CoverLetterInputSchema) body: CoverLetterInput,
  ): Promise<CoverLetter> {
    return this.trabajo.letters.add(me.accountId, body);
  }

  @Delete('letters/:id')
  @HttpCode(204)
  @Throttle(WRITE_THROTTLE)
  removeLetter(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.letters.remove(me.accountId, id);
  }
}
