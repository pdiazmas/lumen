import {
  ErrorResponseSchema,
  LumenError,
  MoneySchema,
  parsePillarList,
  PILLARS,
  PaginationQuerySchema,
} from './index';

describe('Pilares (TRV-18)', () => {
  test('vacío o "all" activa todos', () => {
    expect(parsePillarList(undefined)).toEqual([...PILLARS]);
    expect(parsePillarList('all')).toEqual([...PILLARS]);
  });
  test('lista en orden canónico', () => {
    expect(parsePillarList('citas, social')).toEqual(['social', 'citas']);
  });
  test('rechaza nombres desconocidos', () => {
    expect(() => parsePillarList('social,bank')).toThrow(/bank/);
  });
});

describe('Esquemas estrictos (SEC-12)', () => {
  test('rechaza campos desconocidos', () => {
    expect(MoneySchema.safeParse({ amountCents: 100, currency: 'EUR', extra: 1 }).success).toBe(
      false,
    );
    expect(PaginationQuerySchema.safeParse({ limit: '10', admin: 'true' }).success).toBe(false);
  });
  test('los importes son enteros en céntimos', () => {
    expect(MoneySchema.safeParse({ amountCents: 10.5, currency: 'EUR' }).success).toBe(false);
  });
  test('los límites de paginación se respetan', () => {
    expect(PaginationQuerySchema.parse({}).limit).toBe(20);
    expect(PaginationQuerySchema.safeParse({ limit: 1000 }).success).toBe(false);
  });
});

describe('Errores comunes', () => {
  test('mensaje genérico y estado HTTP', () => {
    const e = new LumenError('RATE_LIMITED');
    expect(e.status).toBe(429);
    expect(ErrorResponseSchema.parse({ error: { code: e.code, message: e.message } })).toBeTruthy();
  });
  test('un pilar apagado responde como no encontrado', () => {
    expect(new LumenError('PILLAR_DISABLED').status).toBe(404);
  });
});
