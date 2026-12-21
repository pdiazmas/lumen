import { cacheName } from '@/messaging/attachments';

describe('Adjuntos descifrados en la caché (MSG-04)', () => {
  test('llevan extensión según su tipo para que iOS los abra', () => {
    expect(cacheName({ id: 'a1', mime: 'audio/mp4' })).toBe('a1-archivo.m4a');
    expect(cacheName({ id: 'a2', mime: 'application/pdf', name: 'factura.pdf' })).toBe(
      'a2-factura.pdf',
    );
    expect(cacheName({ id: 'a3', mime: 'text/x-desconocido', name: '../../x y' })).toBe(
      'a3-.._.._x_y',
    );
  });
});
