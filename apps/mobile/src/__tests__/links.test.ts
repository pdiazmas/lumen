import { resolveLink } from '@/links/deepLinks';

describe('enlaces profundos (TRV-17)', () => {
  test('perfiles y publicaciones desde enlaces cortos, con o sin dominio', () => {
    expect(resolveLink('/u/martasoler')).toBe('/social/perfil/martasoler');
    expect(resolveLink('https://lumen.app/p/0190?utm=x')).toBe('/social/publicacion/0190');
    expect(resolveLink('lumen://i/martasoler')).toBe('/i/martasoler');
    expect(resolveLink('/legal/aviso')).toBe('/legal/aviso');
    expect(resolveLink('lumen://social/lugar?nombre=Lleida#x')).toBe('/social/lugar?nombre=Lleida');
  });

  test('nunca abre una pantalla de pago', () => {
    expect(resolveLink('lumen://ajustes/plus')).toBe('/inicio');
    expect(resolveLink('/citas/planes')).toBe('/inicio');
    expect(resolveLink('https://lumen.app/banco/enviar?importe=500')).toBe('/inicio');
  });

  test('no abre pasos sueltos del acceso o del alta', () => {
    expect(resolveLink('lumen://passkey')).toBe('/inicio');
    expect(resolveLink('/pilares')).toBe('/inicio');
    expect(resolveLink('https://lumen.app/recuperar/espera')).toBe('/inicio');
  });
});
