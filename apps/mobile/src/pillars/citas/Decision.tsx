import type { DatingProfile } from '@lumen/contracts';
import { IconButton, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { nameOf } from './ProfileView';

/** Descartar, like destacado y me gusta, al pie del perfil (lx-foot de m-cit-descubrir). */
export function Decision({
  target,
  busy,
  onPass,
  onLike,
  onSuperlike,
}: {
  target: DatingProfile;
  /** Lo que se está enviando: se ve cuál es y las demás esperan. */
  busy: 'pass' | 'like' | null;
  onPass: () => void;
  onLike: () => void;
  onSuperlike?: () => void;
}) {
  const { t } = useTranslation();
  const name = nameOf(target);
  // Debajo, qué hace cada icono: la estrella no la conoce quien llega por primera vez.
  const choice = (
    icon: 'cerrar' | 'estrella' | 'me-gusta',
    key: 'pass' | 'superlike' | 'like',
    onPress: () => void,
  ) => (
    <View style={{ alignItems: 'center', flex: 1, maxWidth: 104 }}>
      <IconButton
        icon={icon}
        label={t(`citas.${key}`, { name })}
        filled={key === 'like'}
        loading={busy === key}
        disabled={busy !== null && busy !== key}
        onPress={onPress}
      />
      <Text
        variant="caption"
        tone="inkMuted"
        align="center"
        maxFontSizeMultiplier={1.3}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        aria-hidden
      >
        {t(`citas.decide.${key}`)}
      </Text>
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space[2] }}>
      {choice('cerrar', 'pass', onPass)}
      {onSuperlike ? choice('estrella', 'superlike', onSuperlike) : null}
      {choice('me-gusta', 'like', onLike)}
    </View>
  );
}
