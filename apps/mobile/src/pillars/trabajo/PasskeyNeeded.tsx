import { Button, SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/**
 * Acceso seguro de empresa (EMP-09): gestionar una empresa exige entrar con passkey. Se pinta
 * cuando el servidor responde PASSKEY_REQUIRED y lleva a crearla en Seguridad.
 */
export function PasskeyNeeded({ onGo }: { onGo?: () => void }) {
  const { t } = useTranslation();
  return (
    <SecurityAlert
      icon="llave"
      title={t('trabajo.passkey.title')}
      text={t('trabajo.passkey.text')}
      actions={
        <Button
          label={t('trabajo.passkey.create')}
          small
          variant="secondary"
          onPress={() => {
            onGo?.();
            router.push('/seguridad/passkeys');
          }}
        />
      }
    />
  );
}
