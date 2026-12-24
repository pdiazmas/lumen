import { useEffect, useRef } from 'react';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useSectionPage } from '@/shell/SectionContext';

/** Como useFocusedResource, y además vuelve a cargar al volver a su pestaña de Citas. */
export function useSectionResource<T>(load: () => Promise<T>) {
  const resource = useFocusedResource(load);
  const active = useSectionPage()?.active ?? true;
  const { reload } = resource;
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) void reload();
    wasActive.current = active;
  }, [active, reload]);
  return resource;
}
