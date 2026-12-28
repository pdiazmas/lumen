import type { PublicProfile } from '@lumen/contracts';
import { Avatar } from '@lumen/ui';
import { MediaImage } from './MediaImage';
import { nameOf } from './profileName';

/** Foto de perfil, o iniciales si no hay (SOC-01). */
export function ProfileAvatar({
  name,
  photo,
  verified,
  large,
}: {
  name: string;
  photo: string | null;
  verified?: boolean;
  large?: boolean;
}) {
  return (
    <Avatar
      name={name}
      large={large}
      verified={verified}
      photo={photo ? <MediaImage id={photo} poster style={{ flex: 1 }} /> : null}
    />
  );
}

/** La cara de una persona en listas, publicaciones y comentarios. */
export function PersonAvatar({ person }: { person: PublicProfile & { photo?: string | null } }) {
  return (
    <ProfileAvatar name={nameOf(person)} photo={person.photo ?? null} verified={person.verified} />
  );
}
