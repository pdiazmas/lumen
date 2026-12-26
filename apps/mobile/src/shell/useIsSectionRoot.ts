import { useLocalSearchParams } from 'expo-router';
import { useSectionPage } from './SectionContext';

/**
 * Si esta pantalla es una sección de su pilar: una página de su paginador de secciones. Lleva el
 * título de marca y no lleva flecha, porque se cambia de sección con las pestañas de arriba.
 */
export function useIsSectionRoot(): boolean {
  return useSectionPage() !== null;
}

/**
 * Una sección abierta desde fuera de su pilar (el atajo «Comer» de un chat) llega con `volver=1`:
 * lleva flecha para regresar a donde se estaba. Las demás secciones, a las que se pasa desde ella, no.
 */
export function useOpenedFromElsewhere(): boolean {
  const { volver } = useLocalSearchParams<{ volver?: string }>();
  const section = useSectionPage();
  return volver === '1' && section?.entry !== false;
}
