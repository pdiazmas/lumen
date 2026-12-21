import type { PublicProfile } from '@lumen/contracts';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import { compiledPillars } from '@/pillars/registry';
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
 * Búsqueda global (m-trv-buscar, TRV-05). Por ahora busca personas; restaurantes, ofertas y
 * movimientos se añaden cuando lleguen Comida, Trabajo y Banco (D-94).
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
      />
    </Screen>
  );
}
