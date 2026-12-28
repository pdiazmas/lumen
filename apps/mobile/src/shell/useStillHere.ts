import { useNavigation } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useSectionPage } from './SectionContext';

/**
 * Dice si esta pantalla sigue a la vista. Para lo que navega al terminar una petición: con la red
 * lenta, la respuesta puede llegar cuando la persona ya está en otro sitio, y no hay que sacarla de ahí.
 */
export function useStillHere(): () => boolean {
  const navigation = useNavigation();
  const active = useRef(true);
  active.current = useSectionPage()?.active ?? true;
  return useCallback(() => active.current && navigation.isFocused(), [navigation]);
}
