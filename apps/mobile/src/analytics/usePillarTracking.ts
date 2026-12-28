import { AnalyticsAreaSchema, type AnalyticsArea } from '@lumen/contracts';
import { useEffect, useRef } from 'react';
import { track } from './track';

/** El primer tramo de la ruta es el pilar; Inicio, Mensajes o Ajustes son del Núcleo. */
const areaOf = (segment: string): AnalyticsArea => {
  const area = AnalyticsAreaSchema.safeParse(segment);
  return area.success ? area.data : 'nucleo';
};

/**
 * Cuenta cada cambio de pilar (TRV-12): desde la barra es «pilar abierto»; desde un acceso dentro de
 * otro pilar es un recorrido cruzado (TRV-06). Devuelve la función que avisa de un toque en la barra.
 */
export function usePillarTracking(segment: string): () => void {
  const area = areaOf(segment);
  const previous = useRef(area);
  const fromBar = useRef(false);
  useEffect(() => {
    if (area === previous.current) return;
    if (fromBar.current) track('pilar.abierto', area);
    else track('recorrido.cruzado', previous.current, area);
    previous.current = area;
    fromBar.current = false;
  }, [area]);
  return () => {
    fromBar.current = true;
  };
}
