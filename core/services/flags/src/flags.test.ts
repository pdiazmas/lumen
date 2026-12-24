import { compiledPillarsFromEnv, FlagService } from './index';

describe('Interruptores por pilar (TRV-18)', () => {
  test('LUMEN_PILLARS decide qué pilares existen', () => {
    expect(compiledPillarsFromEnv({ LUMEN_PILLARS: 'social,citas' })).toEqual(['social', 'citas']);
    expect(compiledPillarsFromEnv({})).toHaveLength(7);
  });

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

  test('las funciones desconocidas están apagadas por defecto', () => {
    expect(new FlagService(['social']).isEnabled('social.reels.remix')).toBe(false);
  });

  test('proveedor OpenFeature', async () => {
    const p = new FlagService(['social']).asOpenFeatureProvider();
    expect((await p.resolveBooleanEvaluation('pillar.social', false, {})).value).toBe(true);
    expect((await p.resolveBooleanEvaluation('pillar.banco', true, {})).value).toBe(false);
  });
});
