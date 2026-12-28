import { createI18n, languages, pickLanguage, resources, type Language } from './index';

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
  test('en catalán, el artículo se apostrofa delante del 1 y del 11 (A5-18)', () => {
    const until = (lng: Language, date: string) =>
      createI18n(lng).t('tienda.returnUntil', { date });
    expect(until('ca', '11 de gener del 2027')).toBe(
      'La pots tornar fins a l’11 de gener del 2027.',
    );
    expect(until('ca', '1 gen. 2027')).toBe('La pots tornar fins a l’1 gen. 2027.');
    expect(until('ca', '11 d’abril del 2027')).toContain('a l’11 d’abril');
    expect(until('ca', '11 de gen. 2027, 10:30')).toContain('a l’11 de gen. 2027, 10:30');
    // Lo que ha escrito una persona se queda como lo escribió.
    expect(until('ca', 'mercat del 11 de gener')).toContain('mercat del 11 de gener');
    expect(until('ca', '21 de gener del 2027')).toContain('fins al 21 de gener');
    expect(until('es', '11 de enero de 2027')).toContain('el 11 de enero');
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
