import { isOwnLink, resolveLink } from '@/links/deepLinks';

describe('enlaces profundos (TRV-17)', () => {
  test('perfiles y publicaciones desde enlaces cortos, con o sin dominio', () => {
    expect(resolveLink('/u/martasoler')).toBe('/social/perfil/martasoler');
    expect(resolveLink('https://lumen.app/p/0190?utm=x')).toBe('/social/publicacion/0190');
    expect(resolveLink('lumen://i/martasoler')).toBe('/i/martasoler');
    expect(resolveLink('/legal/aviso')).toBe('/legal/aviso');
    expect(resolveLink('/U/@martasoler')).toBe('/social/perfil/martasoler');
    expect(resolveLink('lumen://social/lugar?nombre=Lleida#x')).toBe('/social/lugar?nombre=Lleida');
  });

  test('nunca abre una pantalla de pago', () => {
    expect(resolveLink('lumen://ajustes/plus')).toBe('/inicio');
    expect(resolveLink('/citas/planes')).toBe('/inicio');
    expect(resolveLink('https://lumen.app/banco/enviar?importe=500')).toBe('/inicio');
  });

  test.each([
    'lumen:///(pilares)/banco',
    'lumen:///(pilares)/banco/importe?para=0190a0a0-0000-7000-8000-000000000001',
    'lumen://%62anco/importe',
    'lumen:////banco//importe',
    'lumen://Banco/Importe',
    'lumen://(pilares)/(x)/ajustes/plus',
    'lumen://social/../banco',
    'lumen://%2562anco',
    'lumen://banco%2Fimporte',
    'lumen://%E0%A4%A',
    'lumen://ban%09co/importe',
    'lumen://ajustes/pl%0Dus',
    'https://lumen.app/ci%0Atas/planes',
    'lumen://social/.%09./banco',
  ])('tampoco con la ruta escrita de otra forma: %s (SEG-29)', (link) => {
    expect(resolveLink(link)).toBe('/inicio');
  });

  test('los grupos y las barras de más se quitan de un enlace normal', () => {
    expect(resolveLink('lumen:///(pilares)/social//lugar?nombre=Gr%C3%A0cia')).toBe(
      '/social/lugar?nombre=Gr%C3%A0cia',
    );
  });

  test.each(['lumen://congelada', 'lumen://reactivar', 'lumen://_sitemap'])(
    'ni una pantalla interna: %s (SEG-12)',
    (link) => {
      expect(resolveLink(link)).toBe('/inicio');
    },
  );

  test('un dominio que solo se parece al nuestro no es un enlace propio', () => {
    expect(isOwnLink('https://lumen.app/p/0190')).toBe(true);
    expect(isOwnLink('LUMEN://comida')).toBe(true);
    expect(isOwnLink('https://lumen.app.example/p/0190')).toBe(false);
    expect(isOwnLink('https://example.com/?a=lumen://banco')).toBe(false);
  });

  test('no abre pasos sueltos del acceso o del alta', () => {
    expect(resolveLink('lumen://passkey')).toBe('/inicio');
    expect(resolveLink('/pilares')).toBe('/inicio');
    expect(resolveLink('https://lumen.app/recuperar/espera')).toBe('/inicio');
  });
});
