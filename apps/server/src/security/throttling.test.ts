import { LumenError } from '@lumen/contracts';
import type { ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import { EventEmitter } from 'node:events';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { AUTH_THROTTLE } from '../identity/auth.controller';
import {
  floodGate,
  networkOf,
  PROFILE_READS_PER_HOUR,
  ProfileReadsGuard,
  throttlers,
  UploadSlotsGuard,
} from './throttling';

const asAccount = (accountId: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ principal: { accountId, sessionId: 's' } }) }),
  }) as unknown as ExecutionContext;

describe('lecturas de perfiles por cuenta (SEC-30)', () => {
  test('pasado el máximo por hora se bloquea a esa cuenta y no a las demás', async () => {
    const storage = new ThrottlerStorageService();
    const guard = new ProfileReadsGuard(storage);
    for (let i = 0; i < PROFILE_READS_PER_HOUR; i++)
      await expect(guard.canActivate(asAccount('scraper'))).resolves.toBe(true);
    await expect(guard.canActivate(asAccount('scraper'))).rejects.toEqual(
      new LumenError('RATE_LIMITED'),
    );
    await expect(guard.canActivate(asAccount('marta'))).resolves.toBe(true);
    storage.onApplicationShutdown();
  });
});

describe('límite de las rutas de acceso (SEG-02)', () => {
  test('cuenta por IP aunque cada petición traiga un token inventado distinto', () => {
    const from = (authorization: string) =>
      AUTH_THROTTLE.default.getTracker({ ip: '203.0.113.7', headers: { authorization } });
    expect(from('Bearer uno')).toBe(from('Bearer otro'));
    expect(from('Bearer uno')).toBe('ip:203.0.113.7');
  });
});

describe('de qué red llega cada petición (SEG-97)', () => {
  test('un /64 de IPv6 es una sola red; IPv4 cuenta entera, también escrita como IPv6', () => {
    expect(networkOf('2001:db8:1:1::7')).toBe('2001:db8:1:1::/64');
    expect(networkOf('2001:0db8:1:1:a:b:c:d')).toBe(networkOf('2001:db8:1:1::7'));
    expect(networkOf('2001:db8:1:2::7')).not.toBe(networkOf('2001:db8:1:1::7'));
    expect(networkOf('::1')).toBe('0:0:0:0::/64');
    expect(networkOf('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(networkOf('203.0.113.7')).toBe('203.0.113.7');
  });

  test('el techo por red se mira antes que la sesión, y son diez sesiones (SEG-95)', () => {
    expect(throttlers(120)).toMatchObject([
      { name: 'ip', limit: 1200, ttl: 60_000 },
      { name: 'default', limit: 120, ttl: 60_000 },
    ]);
  });

  test('pasado el techo de todas las rutas juntas, ni se lee el cuerpo (SEG-96)', async () => {
    const storage = new ThrottlerStorageService();
    const gate = floodGate(storage, 1);
    const pass = async (ip: string, path = '/v1/modes') => {
      const next = jest.fn();
      await gate({ ip, path } as Request, {} as Response, next);
      return next.mock.calls[0][0];
    };
    for (let i = 0; i < 50; i++) expect(await pass('203.0.113.7')).toBeUndefined();
    expect(await pass('203.0.113.7')).toEqual(new LumenError('RATE_LIMITED'));
    expect(await pass('203.0.113.8')).toBeUndefined();
    // El chat cuenta aparte: un grupo grande no deja sin LUMEN a toda la red, ni al revés (R5B-04).
    for (let i = 0; i < 200; i++)
      expect(await pass('203.0.113.7', '/v1/messaging/messages')).toBeUndefined();
    expect(await pass('203.0.113.7', '/v1/messaging/devices/x')).toEqual(
      new LumenError('RATE_LIMITED'),
    );
    storage.onApplicationShutdown();
  });
});

test('una cuenta no llena el disco con muchas subidas a la vez (REP-02)', () => {
  const guard = new UploadSlotsGuard();
  const upload = (accountId: string, closed = false) => {
    const res = Object.assign(new EventEmitter(), { closed });
    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({ principal: { accountId } }),
        getResponse: () => res,
      }),
    } as unknown as ExecutionContext;
    guard.canActivate(ctx);
    return () => res.emit('close');
  };
  const [finish] = [upload('marta'), upload('marta'), upload('marta')];
  expect(() => upload('marta')).toThrow(new LumenError('RATE_LIMITED'));
  upload('laia');
  finish!();
  // Quien ya ha cortado no ocupa el hueco que queda.
  for (let i = 0; i < 3; i += 1) upload('marta', true);
  upload('marta');
});
