import { createI18n, languages, pickLanguage, resources } from './index';

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe('Idiomas (NFR-14)', () => {
  const base = keys(resources.es.translation).sort();
  test.each(languages)('%s tiene exactamente las mismas claves que el castellano', (lng) => {
    expect(keys(resources[lng].translation).sort()).toEqual(base);
  });
  test.each(languages)('%s no tiene textos vacíos y conserva las variables', (lng) => {
    const flat = (o: object, p = ''): [string, string][] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v as string]],
      );
    const es = Object.fromEntries(flat(resources.es.translation));
    for (const [k, v] of flat(resources[lng].translation)) {
      expect(v.trim()).not.toBe('');
      const vars = (s: string) => (s.match(/{{\w+}}/g) ?? []).sort();
      expect(vars(v)).toEqual(vars(es[k]!));
    }
  });
  test.each(languages)('%s escribe siempre el apóstrofo curvo', (lng) => {
    expect(JSON.stringify(resources[lng].translation)).not.toContain("'");
  });
  test('traduce e interpola', () => {
    expect(createI18n('ca').t('home.greeting', { name: 'Marta' })).toBe('Hola, Marta');
    expect(createI18n('en').t('nav.banco')).toBe('Bank');
  });
  test('elige idioma según el dispositivo', () => {
    expect(pickLanguage(['ca-ES', 'es-ES'])).toBe('ca');
    expect(pickLanguage(['fr-FR'])).toBe('es');
    expect(pickLanguage(['en_GB'])).toBe('en');
  });
});

test('si el primer idioma del móvil no está, vale el siguiente que sí', () => {
  expect(pickLanguage(['fr-FR', 'ca-ES', 'es-ES'])).toBe('ca');
});
