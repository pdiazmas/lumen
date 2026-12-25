import { HttpException } from '@nestjs/common';
import { z } from 'zod';
import { toErrorResponse } from './errors';
import { ZodPipe } from './validation';

describe('errores que ve quien llama', () => {
  test('un rechazo con un estado poco común es culpa de la petición, no del servidor', () => {
    expect(toErrorResponse(new HttpException('', 415))).toMatchObject({
      status: 400,
      body: { error: { code: 'BAD_REQUEST' } },
    });
  });

  test('si la base no contesta se responde 503, aunque Drizzle envuelva el error', () => {
    const storage = Object.assign(new Error('Slow down'), { $metadata: { httpStatusCode: 503 } });
    expect(toErrorResponse(storage).status).toBe(503);
    const cause = Object.assign(new Error('connect'), { code: 'ECONNREFUSED' });
    expect(toErrorResponse(new Error('Failed query', { cause })).status).toBe(503);
    expect(toErrorResponse(new Error('otro fallo')).status).toBe(500);
  });

  test('un cuerpo anidado sin fin se rechaza sin agotar la pila', () => {
    const body = JSON.parse('['.repeat(20_000) + ']'.repeat(20_000)) as unknown;
    expect(() => new ZodPipe(z.unknown()).transform(body)).toThrow('Hay datos que no son válidos.');
  });
});
