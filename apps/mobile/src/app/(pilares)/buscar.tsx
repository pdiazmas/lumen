import type { PublicProfile } from '@lumen/contracts';
import { EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import ComidaSearchResults from '@/pillars/comida/SearchResults';
import { compiledPillars, isCompiled } from '@/pillars/registry';
import TiendaSearchResults from '@/pillars/tienda/SearchResults';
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
 * Trabajo, locales de Comida y productos de la Tienda. Cada pilar pinta sus propios resultados (D-94).
 */
const BLOCKS = [
  { pillar: 'trabajo', Results: TrabajoSearchResults },
  { pillar: 'comida', Results: ComidaSearchResults },
  { pillar: 'tienda', Results: TiendaSearchResults },
] as const;

/** Los bloques de los pilares y, si ni ellos ni las personas dan nada, un único «sin resultados». */
function PillarResults({ query, people }: { query: string; people: number | null }) {
  const { t } = useTranslation();
  const blocks = BLOCKS.filter((block) => isCompiled(block.pillar));
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const nothing = people === 0 && blocks.every((block) => counts[block.pillar] === 0);
  return (
    <>
      {blocks.map(({ pillar, Results }) => (
        <Results
          key={pillar}
          query={query}
          onFound={(count) =>
            setCounts((current) =>
              current[pillar] === count ? current : { ...current, [pillar]: count },
            )
          }
        />
      ))}
      {nothing ? <EmptyState icon="buscar" title={t('center.noResults')} /> : null}
    </>
  );
}

export default function Buscar() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader big title={t('nav.buscar')} leading={<BackButton />} />}>
      <PeopleSearch
        label={t('center.searchLabel')}
        sectionTitle={t('center.people')}
        onChoose={open}
        autoFocus
        more={(query, people) => <PillarResults query={query} people={people} />}
      />
    </Screen>
  );
}
