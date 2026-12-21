import type { PublicProfile } from '@lumen/contracts';
import { Avatar, ListItem } from '@lumen/ui';
import type { ReactNode } from 'react';
import { nameOf } from './profileName';

/** Fila de una persona en las listas de Social: foto, nombre y @usuario. */
export function PersonRow({
  person,
  last,
  onPress,
  trailing,
}: {
  person: PublicProfile;
  last: boolean;
  onPress?: () => void;
  trailing?: ReactNode;
}) {
  return (
    <ListItem
      leading={<Avatar name={nameOf(person)} verified={person.verified} />}
      title={nameOf(person)}
      subtitle={`@${person.username}`}
      last={last}
      onPress={onPress}
      trailing={trailing}
    />
  );
}
