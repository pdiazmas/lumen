import { z } from 'zod';
import { parseErrorResponse, parseResponse } from './response';

const Item = z.object({ id: z.string() }).strict();
const Page = z
  .object({ items: z.array(Item), owner: z.union([Item, z.null()]), total: z.number() })
  .strict();
const page = { items: [{ id: 'a' }, { id: 'b' }], owner: { id: 'c' }, total: 2 };

describe('leer respuestas de un servidor más nuevo (COD-02)', () => {
  test('lo que sobra se ignora, a cualquier profundidad', () => {
    const newer = {
      ...page,
      next: null,
      items: page.items.map((item) => ({ ...item, tag: { x: 1 } })),
      owner: { id: 'c', badge: true },
    };
    expect(parseResponse(Page, newer)).toEqual(page);
    // El valor recibido no se toca.
    expect(newer.next).toBeNull();
  });

  test('lo que falta o no cuadra sigue siendo un error, aunque también sobre algo', () => {
    expect(() => parseResponse(Page, { ...page, total: undefined })).toThrow();
    expect(() => parseResponse(Page, { ...page, total: '2', next: null })).toThrow();
    expect(() => parseResponse(Page, { ...page, owner: { name: 'c' } })).toThrow();
  });

  test('un código de error nuevo se entiende por su estado', () => {
    const error = (code: string) => ({ error: { code, message: 'Texto', retryAt: 'mañana' } });
    expect(parseErrorResponse(error('SLOT_FULL'), 409)).toEqual({
      code: 'SLOT_FULL',
      message: 'Texto',
    });
    const failed = { error: { code: 'INTERNAL', message: 'Texto', requestId: 'r-1' } };
    expect(parseErrorResponse(failed, 500)).toMatchObject({ requestId: 'r-1' });
    expect(parseErrorResponse(error('CODIGO_NUEVO'), 409).code).toBe('CONFLICT');
    expect(parseErrorResponse(error('CODIGO_NUEVO'), 418).code).toBe('INTERNAL');
  });

  test('un 401 que no ha escrito LUMEN no cierra la sesión de nadie', () => {
    for (const body of [null, 'hotel', { error: 'login' }])
      expect(parseErrorResponse(body, 401).code).toBe('INTERNAL');
  });
});
