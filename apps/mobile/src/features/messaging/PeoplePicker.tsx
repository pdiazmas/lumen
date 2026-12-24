import type { PublicProfile } from '@lumen/contracts';
import { Chip, space } from '@lumen/ui';
import { View } from 'react-native';
import { PeopleSearch } from './PeopleSearch';

interface PeoplePickerProps {
  people: PublicProfile[];
  onChange: (people: PublicProfile[]) => void;
  /** Cuentas que no se pueden elegir, además de las ya elegidas. */
  exclude?: string[];
  max?: number;
  autoFocus?: boolean;
}

/** Elegir varias personas: las elegidas se quitan tocándolas (grupos nuevos, reenvíos). */
export function PeoplePicker({
  people,
  onChange,
  exclude = [],
  max = Infinity,
  autoFocus,
}: PeoplePickerProps) {
  return (
    <>
      {people.length ? (
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2], paddingBottom: space[3] }}
        >
          {people.map((p) => (
            <Chip
              key={p.accountId}
              label={p.displayName ?? `@${p.username}`}
              selected
              onPress={() => onChange(people.filter((x) => x.accountId !== p.accountId))}
            />
          ))}
        </View>
      ) : null}
      {people.length < max ? (
        <PeopleSearch
          exclude={[...exclude, ...people.map((p) => p.accountId)]}
          onChoose={(p) => onChange([...people, p])}
          autoFocus={autoFocus}
        />
      ) : null}
    </>
  );
}
