import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { colors, contrastRatio, initials, makeTheme, orbitaSkin, type ThemeName } from './index';

const themes: ThemeName[] = ['dark', 'light'];
const surfaces = ['surface0', 'surface1', 'surface2'] as const;

describe('Contraste WCAG 2.1 AA de los tokens (NFR-13)', () => {
  const palettes = themes.flatMap((name) => [
    [name, colors[name]] as const,
    [`${name} con la piel de Social`, orbitaSkin.colors[name]] as const,
  ]);
  for (const [t, c] of palettes) {
    test.each(surfaces)(`${t}: texto principal, secundario y terciario ≥ 4.5:1 sobre %s`, (s) => {
      expect(contrastRatio(c.ink, c[s])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.inkMuted, c[s])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.inkSubtle, c[s])).toBeGreaterThanOrEqual(4.5);
    });
    test.each(surfaces)(`${t}: borde de controles ≥ 3:1 sobre %s`, (s) => {
      expect(contrastRatio(c.borderStrong, c[s])).toBeGreaterThanOrEqual(3);
    });
    test(`${t}: texto sobre el botón principal y sobre rellenos de estado`, () => {
      expect(contrastRatio(c.brandInk, c.brand)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.inkInverse, c.ink)).toBeGreaterThanOrEqual(4.5);
      for (const s of ['success', 'danger', 'info'] as const) {
        expect(contrastRatio(c.onAccent, c[s])).toBeGreaterThanOrEqual(4.5);
      }
    });
    test(`${t}: colores de estado legibles como texto sobre el fondo`, () => {
      for (const s of ['success', 'warning', 'danger', 'info', 'brandText'] as const) {
        expect(contrastRatio(c[s], c.surface0)).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
  test.each(
    themes.flatMap((name) => [
      { name, skin: undefined, where: name },
      { name, skin: orbitaSkin, where: `${name} con la piel de Social` },
    ]),
  )('alto contraste, $where: los textos, los estados y el botón llegan a 7:1', ({ name, skin }) => {
    const theme = makeTheme(name, { highContrast: true }, skin);
    const c = theme.colors;
    expect(contrastRatio(c.brandInk, c.brand)).toBeGreaterThanOrEqual(7);
    if (theme.skin) expect(contrastRatio(theme.skin.link, c.surface0)).toBeGreaterThanOrEqual(7);
    for (const ink of [
      'ink',
      'inkMuted',
      'inkSubtle',
      'success',
      'danger',
      'warning',
      'info',
      'brandText',
    ] as const) {
      for (const s of surfaces) expect(contrastRatio(c[ink], c[s])).toBeGreaterThanOrEqual(7);
    }
  });
  test('el ámbar de marca es el mismo en los dos temas', () => {
    expect(colors.dark.brand).toBe('#FFB21A');
    expect(colors.light.brand).toBe('#FFB21A');
  });
});

describe('Consistencia con el sistema de diseño (NFR-21)', () => {
  test('ningún componente escribe colores a mano', () => {
    const dir = join(__dirname, 'components');
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), 'utf8');
      expect({ f, hex: src.match(/#[0-9a-fA-F]{3,8}\b/g) }).toEqual({ f, hex: null });
    }
  });
});

describe('iniciales del avatar', () => {
  test('toman la primera letra de cada palabra, no los signos', () => {
    expect(initials('Marta (agente)')).toBe('MA');
    expect(initials('@laiagiro')).toBe('L');
    expect(initials('¡Òscar Vila!')).toBe('ÒV');
  });
});
