import type { PublicProfile } from '@lumen/contracts';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import ComidaSearchResults from '@/pillars/comida/SearchResults';
import { compiledPillars, isCompiled } from '@/pillars/registry';
import TrabajoSearchResults from '@/pillars/trabajo/SearchResults';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Con Social, a su perfil; sin Social, a un chat con esa persona. */
function open({ accountId, username }: PublicProfile) {
  if (compiledPillars().includes('social')) {
    router.push({ pathname: '/social/perfil/[usuario]', params: { usuario: username } });
  } else {
    router.push({ pathname: '/mensajes/[id]', params: { id: accountId } });
  }
}

/**
 * Búsqueda global (m-trv-buscar, TRV-05): personas y, con sus pilares en el binario, ofertas de
 * Trabajo y locales de Comida. Cada pilar pinta sus propios resultados (D-94).
 */
export default function Buscar() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader big title={t('nav.buscar')} leading={<BackButton />} />}>
      <PeopleSearch
        label={t('center.searchLabel')}
        sectionTitle={t('center.people')}
        onChoose={open}
        autoFocus
        more={(query) => (
          <>
            {isCompiled('trabajo') ? <TrabajoSearchResults query={query} /> : null}
            {isCompiled('comida') ? <ComidaSearchResults query={query} /> : null}
          </>
        )}
      />
    </Screen>
  );
}
