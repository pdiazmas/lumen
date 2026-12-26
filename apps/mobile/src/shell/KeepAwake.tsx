import { useKeepAwake } from 'expo-keep-awake';

/** Mientras está en pantalla, el móvil no se apaga solo. */
export function KeepAwake() {
  useKeepAwake();
  return null;
}
