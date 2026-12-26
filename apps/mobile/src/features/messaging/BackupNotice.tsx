import { Button, SecurityAlert, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { backupNotice, markBackupCodeSeen } from '@/messaging/backup';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';

/**
 * La copia se hace sola con una clave que nadie ha visto: sin apuntarla, no se podría abrir (MSG-28).
 * Y si hay una de antes sin recuperar, este móvil no hace ninguna: también se dice (R8A-02).
 */
export function BackupNotice({ runtime }: { runtime: MessagingRuntime }) {
  const { t } = useTranslation();
  const notice = useMessagingData(backupNotice);
  if (!notice) return null;
  const pending = notice === 'restore';
  return (
    <SecurityAlert
      tone="info"
      icon={pending ? 'descargar' : 'llave'}
      title={t(pending ? 'messages.pendingBackup' : 'messages.noteCode')}
      text={t(pending ? 'messages.pendingBackupText' : 'messages.noteCodeText')}
      actions={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Button
            label={t(pending ? 'messages.seeBackup' : 'messages.seeCode')}
            variant="secondary"
            small
            onPress={() => router.push('/mensajes/copia')}
          />
          {pending ? null : (
            <Button
              label={t('messages.notNow')}
              variant="ghost"
              small
              onPress={() => void markBackupCodeSeen(runtime)}
            />
          )}
        </View>
      }
    />
  );
}
