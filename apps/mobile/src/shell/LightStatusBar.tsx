import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

/** Hora y batería en blanco mientras se ve una pantalla que va siempre sobre oscuro. */
export function LightStatusBar() {
  return useIsFocused() ? <StatusBar style="light" /> : null;
}
