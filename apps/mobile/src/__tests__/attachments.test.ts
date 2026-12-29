import { cacheName, downloadError } from '@/messaging/attachmentFormat';

describe('Adjuntos descifrados en la caché (MSG-04)', () => {
  test('llevan un nombre legible y extensión según su tipo para que iOS los abra', () => {
    expect(cacheName({ type: 'voice', mime: 'audio/mp4' })).toBe('LUMEN nota de voz.m4a');
    expect(cacheName({ type: 'file', mime: 'application/pdf', name: 'factura.pdf' })).toBe(
      'factura.pdf',
    );
    expect(cacheName({ type: 'file', mime: 'text/x-desconocido', name: '../a/b' })).toBe('_a_b');
    expect(cacheName({ type: 'image', mime: 'image/jpeg', name: '..' })).toBe('LUMEN foto.jpg');
  });

  test('una bajada rechazada con 401 cuenta como sesión caducada para renovar el token', () => {
    expect(downloadError(new Error('response has status 401'))).toMatchObject({
      code: 'UNAUTHENTICATED',
      status: 401,
    });
    expect(downloadError(new Error('response has status: 404'))).toMatchObject({ status: 404 });
    expect(downloadError(new Error('The Internet connection appears to be offline'))).toMatchObject(
      { code: 'NETWORK' },
    );
  });
});
