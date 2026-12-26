import type { PublicProfile } from '@lumen/contracts';
import { EmptyState, useAnnouncement } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { refreshVisible } from '@/api/visible';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import ComidaSearchResults from '@/pillars/comida/SearchResults';
import { compiledPillars, isCompiled } from '@/pillars/registry';
import TiendaSearchResults from '@/pillars/tienda/SearchResults';
import TrabajoSearchResults from '@/pillars/trabajo/SearchResults';
import { BackButton } from '@/shell/BackButton';
import { LoadError } from '@/shell/LoadError';
import { Screen, ScreenHeader } from '@/shell/Screen';
import type { SearchCount } from '@/shell/useSearchResults';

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

/**
 * Los bloques de los pilares y, si ni ellos ni las personas dan nada, un único «sin resultados». Si
 * alguna búsqueda ha fallado se dice: «sin resultados» haría creer que esa persona no existe.
 */
function PillarResults({ query, people }: { query: string; people: SearchCount }) {
  const { t } = useTranslation();
  const blocks = BLOCKS.filter((block) => isCompiled(block.pillar));
  const [counts, setCounts] = useState<Record<string, SearchCount>>({});
  const all = [people, ...blocks.map((block) => counts[block.pillar] ?? null)];
  const failed = all.includes('failed');
  const done = !failed && !all.includes(null);
  const total = all.reduce<number>((sum, count) => sum + (Number(count) || 0), 0);
  // Los resultados aparecen solos bajo el campo: quien no ve la pantalla necesita oírlo.
  useAnnouncement(
    done ? (total ? t('center.results', { count: total }) : t('center.noResults')) : null,
    true,
  );
  if (query.trim().length < 2) {
    return <EmptyState icon="buscar" title={t('center.searchHint')} />;
  }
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
      {failed ? <LoadError onRetry={refreshVisible} /> : null}
      {done && !total ? <EmptyState icon="buscar" title={t('center.noResults')} /> : null}
    </>
  );
}

export default function Buscar() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader big title={t('nav.buscar')} leading={<BackButton />} />}>
      <PeopleSearch
        label={t('home.searchPlaceholder')}
        sectionTitle={t('center.people')}
        onChoose={open}
        autoFocus
        more={(query, people) => <PillarResults query={query} people={people} />}
      />
    </Screen>
  );
}
