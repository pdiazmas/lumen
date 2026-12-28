import type { PublicProfile } from '@lumen/contracts';
import { Avatar, EmptyState, ListItem, TextField } from '@lumen/ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { refreshVisible } from '@/api/visible';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import type { SearchCount } from '@/shell/useSearchResults';
import { useDirectorySearch } from './useDirectorySearch';

/** Lo más largo que admiten los buscadores del servidor. */
const QUERY_MAX = 40;

interface PeopleSearchProps {
  onChoose: (profile: PublicProfile) => void;
  /** Cuentas que no se ofrecen (ya elegidas o ya en el grupo). */
  exclude?: string[];
  autoFocus?: boolean;
  /** Texto del campo y título de la lista; por defecto, los de un chat nuevo. */
  label?: string;
  sectionTitle?: string;
  /**
   * Más resultados para el mismo texto (búsqueda global): con ellos no se dice «nadie»; el vacío
   * común, o el fallo, lo pinta quien los junta, que recibe cuántas personas hay.
   */
  more?: (query: string, people: SearchCount) => ReactNode;
}

/** Buscar personas de LUMEN por nombre o @usuario y elegir una. */
export function PeopleSearch({
  onChoose,
  exclude = [],
  autoFocus,
  label,
  sectionTitle,
  more,
}: PeopleSearchProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [count, setCount] = useState<SearchCount>(null);
  const found = useDirectorySearch(query, setCount);
  const results = found?.filter((p) => !exclude.includes(p.accountId));
  return (
    <>
      <TextField
        label={label ?? t('messages.search')}
        search
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        maxLength={QUERY_MAX}
      />
      {count === 0 && !more ? <EmptyState icon="buscar" title={t('messages.noResults')} /> : null}
      {count === 'failed' && !more ? <LoadError onRetry={refreshVisible} /> : null}
      {results?.length ? (
        <ListSection title={sectionTitle ?? t('messages.contacts')}>
          <View>
            {results.map((p, i) => (
              <ListItem
                key={p.accountId}
                leading={<Avatar name={p.displayName ?? p.username} verified={p.verified} />}
                title={p.displayName ?? `@${p.username}`}
                subtitle={`@${p.username}`}
                last={i === results.length - 1}
                onPress={() => {
                  // Elegida la persona, la búsqueda vuelve a empezar: no queda un «nadie» engañoso. En
                  // la global se sigue mirando: al volver de un perfil están los demás.
                  if (!more) setQuery('');
                  onChoose(p);
                }}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      {more?.(query, count)}
    </>
  );
}
