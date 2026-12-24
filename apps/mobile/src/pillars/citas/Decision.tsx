import type { DatingProfile } from '@lumen/contracts';
import { IconButton, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { nameOf } from './ProfileView';

/** Descartar, like destacado y me gusta, al pie del perfil (lx-foot de m-cit-descubrir). */
export function Decision({
  target,
  onPass,
  onLike,
  onSuperlike,
}: {
  target: DatingProfile;
  onPass: () => void;
  onLike: () => void;
  onSuperlike?: () => void;
}) {
  const { t } = useTranslation();
  const name = nameOf(target);
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space[6] }}>
      <IconButton icon="cerrar" label={t('citas.pass', { name })} onPress={onPass} />
      {onSuperlike ? (
        <IconButton icon="estrella" label={t('citas.superlike', { name })} onPress={onSuperlike} />
      ) : null}
      <IconButton icon="me-gusta" label={t('citas.like', { name })} filled onPress={onLike} />
    </View>
  );
}
