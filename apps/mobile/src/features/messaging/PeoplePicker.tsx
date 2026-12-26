import { Chip, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { PeopleSearch } from './PeopleSearch';

/** Una persona o un chat elegido. */
export interface Picked {
  id: string;
  name: string;
}

interface PeoplePickerProps {
  people: Picked[];
  onChange: (people: Picked[]) => void;
  /** Cuentas que no se pueden elegir, además de las ya elegidas. */
  exclude?: string[];
  max?: number;
  autoFocus?: boolean;
  /** Sin buscador, solo se quitan las elegidas: donde no se puede escribir a cualquiera. */
  search?: boolean;
}

/** Elegir varias personas: las elegidas se quitan tocándolas (grupos nuevos, reenvíos). */
export function PeoplePicker({
  people,
  onChange,
  exclude = [],
  max = Infinity,
  autoFocus,
  search = true,
}: PeoplePickerProps) {
  const { t } = useTranslation();
  return (
    <>
      {people.length ? (
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2], paddingBottom: space[3] }}
        >
          {people.map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              icon="cerrar"
              accessibilityLabel={t('messages.removePerson', { name: p.name })}
              selected
              onPress={() => onChange(people.filter((x) => x.id !== p.id))}
            />
          ))}
        </View>
      ) : null}
      {search && people.length < max ? (
        <PeopleSearch
          exclude={[...exclude, ...people.map((p) => p.id)]}
          onChoose={(p) =>
            onChange([...people, { id: p.accountId, name: p.displayName ?? `@${p.username}` }])
          }
          autoFocus={autoFocus}
        />
      ) : null}
    </>
  );
}
