import type { PublicProfile } from '@lumen/contracts';
import { ListItem } from '@lumen/ui';
import type { ReactNode } from 'react';
import { PersonAvatar } from './PersonAvatar';
import { nameOf } from './profileName';

/** Fila de una persona en las listas de Social: foto, nombre y @usuario. */
export function PersonRow({
  person,
  last,
  onPress,
  trailing,
}: {
  person: PublicProfile & { photo?: string | null };
  last: boolean;
  onPress?: () => void;
  trailing?: ReactNode;
}) {
  return (
    <ListItem
      leading={<PersonAvatar person={person} />}
      title={nameOf(person)}
      subtitle={`@${person.username}`}
      last={last}
      onPress={onPress}
      trailing={trailing}
      trailingControl={Boolean(trailing)}
    />
  );
}
