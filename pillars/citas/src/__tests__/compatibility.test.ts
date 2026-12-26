import { boxAround, coarse, distanceBand, distanceKm, withinAges, widest } from '../compatibility';

const LLEIDA = { lat: 41.6176, lon: 0.62 };

describe('distancias sin situar a nadie (SEG-64)', () => {
  test('la ubicación se guarda en casillas de unos 5 km', () => {
    expect(coarse(LLEIDA)).toEqual({ lat: 41.6, lon: 0.6 });
    expect(coarse({ lat: 41.6249, lon: 0.6249 })).toEqual({ lat: 41.6, lon: 0.6 });
    expect(coarse({ lat: -33.8688, lon: 151.2093 })).toEqual({ lat: -33.85, lon: 151.2 });
  });

  test.each([
    [0, 5],
    [4.9, 5],
    [5, 10],
    [24, 25],
    [130, 250],
    [499, 500],
    [500, null],
  ])('%d km se enseña como «menos de %s»', (km, band) => {
    expect(distanceBand(km)).toBe(band);
  });

  test('sin las dos ubicaciones no hay distancia, y las antípodas no dan error', () => {
    expect(distanceKm({ lat: null, lon: null }, LLEIDA)).toBeNull();
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(20015, -1);
  });
});

describe('rectángulo que descarta en la base', () => {
  const inside = (box: ReturnType<typeof boxAround>, { lat, lon }: typeof LLEIDA) =>
    lat >= box.latMin &&
    lat <= box.latMax &&
    (!box.lon || (lon >= box.lon.min && lon <= box.lon.max));

  test.each([
    ['Lleida', LLEIDA, 160],
    ['cerca del polo', { lat: 84, lon: 20 }, 300],
    ['Fiyi, junto al meridiano 180', { lat: -17.7, lon: 179.5 }, 160],
    ['ecuador', { lat: 0, lon: -10 }, 10],
  ])('en %s contiene a todas las personas que están a esa distancia', (_name, place, km) => {
    const box = boxAround(place, km);
    for (let angle = 0; angle < 360; angle += 15) {
      // Punto justo dentro de la distancia, en cada dirección.
      const rad = (d: number) => (d * Math.PI) / 180;
      const d = (km * 0.999) / 6371;
      const lat = Math.asin(
        Math.sin(rad(place.lat)) * Math.cos(d) +
          Math.cos(rad(place.lat)) * Math.sin(d) * Math.cos(rad(angle)),
      );
      const lon =
        rad(place.lon) +
        Math.atan2(
          Math.sin(rad(angle)) * Math.sin(d) * Math.cos(rad(place.lat)),
          Math.cos(d) - Math.sin(rad(place.lat)) * Math.sin(lat),
        );
      const point = {
        lat: (lat * 180) / Math.PI,
        lon: (((((lon * 180) / Math.PI + 540) % 360) + 360) % 360) - 180,
      };
      expect(distanceKm(place, point)!).toBeLessThanOrEqual(km);
      expect(inside(box, point)).toBe(true);
    }
  });
});

describe('edades', () => {
  test('los dos extremos entran, y 99 quiere decir «99 o más»', () => {
    const range = { ageMin: 25, ageMax: 34 };
    expect([24, 25, 34, 35].map((age) => withinAges(range, age))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(withinAges({ ageMin: 60, ageMax: 99 }, 104)).toBe(true);
  });

  test('ampliar el rango abre tres años y el doble de distancia, nunca a menores', () => {
    const range = {
      interestedIn: ['mujer' as const],
      ageMin: 19,
      ageMax: 30,
      maxDistanceKm: 20,
      intentions: [],
    };
    expect(widest({ ...range, expandRange: true })).toMatchObject({
      ageMin: 18,
      ageMax: 33,
      maxDistanceKm: 40,
    });
  });
});
