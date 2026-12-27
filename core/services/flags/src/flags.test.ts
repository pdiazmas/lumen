import { FlagService } from './index';

describe('Interruptores por pilar (TRV-18)', () => {
  test('un pilar no compilado no se puede encender en ejecución', () => {
    const f = new FlagService(['social', 'citas'], { 'pillar.banco': { enabled: true } });
    expect(f.isPillarEnabled('banco')).toBe(false);
    expect(f.enabledPillars()).toEqual(['social', 'citas']);
  });

  test('reglas por ciudad y por grupo', () => {
    const f = new FlagService(['social', 'citas', 'comida'], {
      'pillar.comida': { enabled: true, cities: ['lleida'] },
      'pillar.citas': { enabled: true, groups: ['probadores'] },
    });
    expect(f.isPillarEnabled('comida', { city: 'lleida' })).toBe(true);
    expect(f.isPillarEnabled('comida', { city: 'girona' })).toBe(false);
    expect(f.isPillarEnabled('citas', { groups: ['probadores'] })).toBe(true);
    expect(f.isPillarEnabled('citas')).toBe(false);
  });

  test('apagado inmediato', () => {
    const f = new FlagService(['social']);
    expect(f.isPillarEnabled('social')).toBe(true);
    f.kill('pillar.social');
    expect(f.isPillarEnabled('social')).toBe(false);
  });

  test('una pausa deja de responder ese pilar y, al quitarla, vuelve con sus reglas', () => {
    const f = new FlagService(['social', 'comida'], {
      'pillar.comida': { enabled: true, cities: ['lleida'] },
    });
    f.pause(['comida', 'banco']);
    expect(f.isPillarEnabled('comida', { city: 'lleida' })).toBe(false);
    expect(f.isPillarEnabled('social')).toBe(true);
    f.pause([]);
    expect(f.isPillarEnabled('comida', { city: 'lleida' })).toBe(true);
    expect(f.isPillarEnabled('comida')).toBe(false);
    expect(f.isPillarEnabled('banco')).toBe(false);
  });

  test('las funciones desconocidas están apagadas por defecto', () => {
    expect(new FlagService(['social']).isEnabled('social.reels.remix')).toBe(false);
  });
});
