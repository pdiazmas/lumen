import {
  DATING_AGE_MAX,
  DATING_AGE_MIN,
  DATING_DISTANCE_MAX_KM,
  GenderSchema,
  type DatingPreferences,
} from '@lumen/contracts';

/** No queda nada que ampliar: proponerlo sería mandar a una pantalla sin salida. */
export const isWidest = (wanted: DatingPreferences) =>
  wanted.interestedIn.length === GenderSchema.options.length &&
  wanted.ageMin === DATING_AGE_MIN &&
  wanted.ageMax === DATING_AGE_MAX &&
  wanted.maxDistanceKm === DATING_DISTANCE_MAX_KM &&
  !wanted.intentions.length;
