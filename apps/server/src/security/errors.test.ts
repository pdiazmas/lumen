import { HttpException } from '@nestjs/common';
import pinoHttp, { type Options } from 'pino-http';
import { z } from 'zod';
import { toErrorResponse } from './errors';
import { loggerParams } from './logging';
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

  test('medio emoji, que la base no guarda, se rechaza; uno entero no (CON-06)', () => {
    const pipe = new ZodPipe(z.object({ text: z.string() }));
    expect(() => pipe.transform({ text: 'hola \ud83d' })).toThrow('Hay datos que no son válidos.');
    expect(pipe.transform({ text: 'hola 😀' })).toEqual({ text: 'hola 😀' });
  });
});

test('una línea del registro no dice a quién se mira ni lleva credenciales o documentos (PRI-16)', () => {
  const lines: string[] = [];
  const options = loggerParams('info', false).pinoHttp as Options;
  const { logger: log } = pinoHttp(options, { write: (line) => void lines.push(line) });
  const id = '01900000-0000-7000-8000-00000000000a';
  const headers = { authorization: 'Bearer secreto', cookie: 'secreto' };
  for (const path of [
    `banco/people/${id}?q=secreto`,
    'profiles/secreto',
    'username-availability/secreto',
    'account/passkeys/secreto',
    'identity-verification/secreto/complete',
  ])
    log.info({ req: { id: 1, method: 'GET', url: `/v1/${path}`, headers } });
  const cause = new Error('invalid input: secreto');
  const err = new Error('Failed query: select … params: secreto', { cause });
  log.error({ err }, 'request errored');
  log.error(err);
  // Así llega lo que se escribe con el registro de Nest.
  log.error({ err }, undefined);
  const fields = [
    'password',
    'token',
    'accessToken',
    'refreshToken',
    'otp',
    'iban',
    'dni',
    'document',
  ];
  log.info({ person: Object.fromEntries(fields.map((field) => [field, 'secreto'])) });
  expect(lines).toHaveLength(9);
  for (const line of lines.slice(5, 8)) expect(line).toContain('"type":"Error (Error)"');
  expect(lines[0]).toContain('/v1/banco/people/:id');
  for (const trace of ['secreto', id]) expect(lines.join('')).not.toContain(trace);
});
