import type { MessageSender } from '@lumen/contracts';
import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from '../security/decorators';

const MAX_MESSAGES = 20;

interface OutboxMessage {
  to: string;
  template: string;
  vars: Record<string, string>;
  at: string;
}

/**
 * Envío falso de SMS y emails para desarrollo: no sale nada de la máquina y los mensajes se leen
 * en /v1/dev/outbox. Solo se registra con NODE_ENV=development (coste cero, datos sintéticos).
 */
export class DevOutbox implements MessageSender {
  readonly messages: OutboxMessage[] = [];

  async send(to: { address: string }, template: string, vars: Record<string, string>) {
    this.messages.unshift({ to: to.address, template, vars, at: new Date().toISOString() });
    this.messages.length = Math.min(this.messages.length, MAX_MESSAGES);
  }
}

export const DEV_OUTBOX = Symbol('DEV_OUTBOX');

@Public()
@Controller('v1/dev/outbox')
export class DevOutboxController {
  constructor(@Inject(DEV_OUTBOX) private readonly outbox: DevOutbox) {}

  @Get()
  list() {
    return { items: this.outbox.messages };
  }
}
