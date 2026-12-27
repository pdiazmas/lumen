import { APP_CONTRACT, APP_CONTRACT_HEADER } from '@lumen/contracts';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { LaterFields } from './later-fields';

const PAYMENTS = { scheduled: [{ id: 'a', lastFailed: true, ended: true }, { id: 'b' }] };

@Controller()
class PaymentsController {
  @Get()
  @LaterFields('ended')
  list() {
    return PAYMENTS;
  }
}

@Module({ controllers: [PaymentsController] })
class PaymentsModule {}

test('lo añadido después no llega a la primera app, que rechazaría la lista entera (R10A-01)', async () => {
  const app = await NestFactory.create<NestExpressApplication>(PaymentsModule, { logger: false });
  await app.init();
  try {
    const list = () => request(app.getHttpServer()).get('/');
    const first = await list().expect(200);
    expect(first.body).toEqual({ scheduled: [{ id: 'a', lastFailed: true }, { id: 'b' }] });
    const current = await list().set(APP_CONTRACT_HEADER, String(APP_CONTRACT)).expect(200);
    expect(current.body).toEqual(PAYMENTS);
  } finally {
    await app.close();
  }
});
