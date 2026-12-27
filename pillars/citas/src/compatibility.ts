import {
  ageOn,
  DATING_AGE_MAX,
  DATING_AGE_MIN,
  type DatingPreferences,
  type LocationUpdate,
} from '@lumen/contracts';
import type { ProfileRow } from './profiles';

const EARTH_KM = 6371;
/**
 * Lado de la cuadrícula en la que se guarda cada ubicación, en grados: unos 5 km. Es lo más fino que
 * nadie puede averiguar, ni probando distancias máximas desde muchos sitios (SEG-64).
 */
const GRID_DEGREES = 0.05;
const KM_PER_DEGREE = 111.2;
/** La distancia se enseña por tramos («a menos de 5 km»), nunca exacta (SEG-64). */
const DISTANCE_BANDS_KM = [5, 10, 25, 50, 100, 250, 500];
/** Si se acaban los perfiles y se permite, el rango se abre unos años y el doble de distancia. */
export const EXPAND_YEARS = 3;
const EXPAND_DISTANCE = 2;

/** Lo que una persona pide de otra. */
export type Range = Pick<
  DatingPreferences,
  'interestedIn' | 'ageMin' | 'ageMax' | 'maxDistanceKm' | 'intentions'
>;
type Place = Pick<ProfileRow, 'lat' | 'lon'>;

/** Dónde está alguien para los demás. */
export const shownPlace = (row: Pick<ProfileRow, 'shownLat' | 'shownLon'>): Place => ({
  lat: row.shownLat,
  lon: row.shownLon,
});

/** Centro de la casilla de la cuadrícula en la que cae un punto. */
export const coarse = ({ lat, lon }: LocationUpdate): LocationUpdate => {
  const snap = (degrees: number) =>
    Number((Math.round(degrees / GRID_DEGREES) * GRID_DEGREES).toFixed(2));
  return { lat: snap(lat), lon: snap(lon) };
};

/** Tope del tramo en el que cae una distancia; más allá del último, no se dice. */
export const distanceBand = (km: number): number | null =>
  DISTANCE_BANDS_KM.find((limit) => km < limit) ?? null;

/** Distancia entre dos puntos en km (fórmula del semiverseno), si se conocen los dos. */
export function distanceKm(a: Place, b: Place): number | null {
  if (a.lat === null || a.lon === null || b.lat === null || b.lon === null) return null;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Rectángulo que contiene todo lo que está a menos de `km` de un punto, para descartar en la base.
 * Sin límites de longitud cerca de los polos o del meridiano 180, donde el rectángulo se parte.
 */
export function boxAround({ lat, lon }: LocationUpdate, km: number) {
  const dLat = (km / KM_PER_DEGREE) * 1.01;
  const latMin = lat - dLat;
  const latMax = lat + dLat;
  const widest = Math.max(Math.abs(latMin), Math.abs(latMax));
  const dLon = widest < 85 ? dLat / Math.cos((widest * Math.PI) / 180) : 360;
  const whole = lon - dLon < -180 || lon + dLon > 180;
  return { latMin, latMax, lon: whole ? null : { min: lon - dLon, max: lon + dLon } };
}

/** El rango algo más abierto, para cuando se acaban los perfiles. */
const widen = <T extends Range>(range: T): T => ({
  ...range,
  ageMin: Math.max(DATING_AGE_MIN, range.ageMin - EXPAND_YEARS),
  ageMax: range.ageMax + EXPAND_YEARS,
  maxDistanceKm: range.maxDistanceKm * EXPAND_DISTANCE,
});

/** Lo más lejos que llega alguien: su rango o, si deja ampliarlo, el abierto. */
export const widest = (range: Range & Pick<DatingPreferences, 'expandRange'>): Range =>
  range.expandRange ? widen(range) : range;

/** El tope de edad de las preferencias, 99, quiere decir «99 o más». */
export const withinAges = (range: Pick<Range, 'ageMin' | 'ageMax'>, age: number) =>
  age >= range.ageMin && (age <= range.ageMax || range.ageMax >= DATING_AGE_MAX);

/** Una persona encaja con lo que pide otra: género, edad, distancia e intención. */
export const fits = (range: Range, person: ProfileRow, today: Date, km: number | null) =>
  range.interestedIn.includes(person.gender) &&
  (!range.intentions.length || range.intentions.includes(person.intention)) &&
  withinAges(range, ageOn(person.birthDate, today)) &&
  (km === null || km <= range.maxDistanceKm);

/** El día de una fecha (AAAA-MM-DD). */
export const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** Busca amistad y quiere ver solo a quien busca lo mismo. */
export const isOnlyFriends = (
  { intention }: Pick<ProfileRow, 'intention'>,
  { intentions }: Pick<Range, 'intentions'>,
) => intention === 'amistad' && intentions.length === 1 && intentions[0] === 'amistad';

/** El filtro por intención es una ventaja de quien mira: no quita a nadie de lo que ven otros. */
export const withoutIntentions = <T extends Range>(range: T): T => ({ ...range, intentions: [] });
