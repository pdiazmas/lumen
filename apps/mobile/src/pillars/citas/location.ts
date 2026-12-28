import * as Location from 'expo-location';
import { citasApi } from './api';

/** Dos decimales: unos 1 km. La ubicación exacta no sale del móvil. */
const approx = (degrees: number) => Math.round(degrees * 100) / 100;

/**
 * Pide permiso para la ubicación mientras se usa la app y manda una aproximada, solo para
 * calcular distancias en Descubrir (CIT-05). Devuelve si se ha podido compartir.
 */
export async function shareApproxLocation(): Promise<boolean> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return false;
  const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
  await citasApi.locate({ lat: approx(coords.latitude), lon: approx(coords.longitude) });
  return true;
}
