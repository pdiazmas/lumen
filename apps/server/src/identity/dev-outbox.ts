import type { MessageSender } from '@lumen/contracts';
import {
  Controller,
  Get,
  Inject,
  Injectable,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { LumenError } from '@lumen/contracts';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config';
import { Public } from '../security/decorators';
import { AUTH_THROTTLE } from './auth.controller';

const MAX_MESSAGES = 20;

interface OutboxMessage {
  to: string;
  template: string;
  vars: Record<string, string>;
  at: string;
}

/**
 * Envío falso de SMS y emails: no sale nada de la máquina y los mensajes se leen en
 * /v1/dev/outbox (coste cero, datos sintéticos). Existe en desarrollo y, con clave, en `preview`.
 */
export class DevOutbox implements MessageSender {
  readonly channels = ['sms', 'email'] as const;
  readonly messages: OutboxMessage[] = [];

  async send(to: { address: string }, template: string, vars: Record<string, string>) {
    this.messages.unshift({ to: to.address, template, vars, at: new Date().toISOString() });
    this.messages.length = Math.min(this.messages.length, MAX_MESSAGES);
  }
}

export const DEV_OUTBOX = Symbol('DEV_OUTBOX');

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Pide la clave del buzón, si la hay, con el acceso básico de HTTP: Safari la pregunta y la guarda.
 * El usuario da igual. Sin esto, cualquiera leería los códigos y entraría en cualquier cuenta.
 */
@Injectable()
export class OutboxKeyGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(ctx: ExecutionContext): boolean {
    const key = this.config.devOutbox?.key;
    if (!key) return true;
    const http = ctx.switchToHttp();
    const encoded = /^Basic (.+)$/.exec(
      http.getRequest<Request>().headers.authorization ?? '',
    )?.[1];
    const given = Buffer.from(encoded ?? '', 'base64').toString();
    const password = given.slice(given.indexOf(':') + 1);
    if (timingSafeEqual(digest(password), digest(key))) return true;
    http.getResponse<Response>().setHeader('WWW-Authenticate', 'Basic realm="LUMEN"');
    throw new LumenError('UNAUTHENTICATED');
  }
}

@Public()
@Throttle(AUTH_THROTTLE)
@UseGuards(OutboxKeyGuard)
@Controller('v1/dev/outbox')
export class DevOutboxController {
  constructor(@Inject(DEV_OUTBOX) private readonly outbox: DevOutbox) {}

  @Get()
  list() {
    return { items: this.outbox.messages };
  }
}
