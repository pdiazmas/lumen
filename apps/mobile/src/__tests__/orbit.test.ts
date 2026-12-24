import { orbit } from '@/shell/OrbitMenu';

describe('menú en órbita', () => {
  test('reparte las opciones en círculo, la primera arriba', () => {
    expect(orbit(4, 100)).toEqual([
      { x: 0, y: -100 },
      { x: 100, y: 0 },
      { x: 0, y: 100 },
      { x: -100, y: 0 },
    ]);
  });

  test('con siete opciones ninguna pisa a la de al lado', () => {
    const places = orbit(7, 112);
    places.forEach((a, i) => {
      const b = places[(i + 1) % places.length]!;
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(88);
    });
  });
});
