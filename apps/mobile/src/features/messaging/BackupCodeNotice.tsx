import { Button, SecurityAlert, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { backupCodeUnseen, markBackupCodeSeen } from '@/messaging/backup';

/** La copia se hace sola con una clave que nadie ha visto: sin apuntarla, no se podría abrir (MSG-28). */
export function BackupCodeNotice({ accountId }: { accountId: string }) {
  const { t } = useTranslation();
  const [unseen, setUnseen] = useState(false);
  useFocusEffect(
    useCallback(() => {
      void backupCodeUnseen(accountId)
        .then(setUnseen)
        .catch(() => undefined);
    }, [accountId]),
  );
  if (!unseen) return null;
  return (
    <SecurityAlert
      tone="info"
      icon="llave"
      title={t('messages.noteCode')}
      text={t('messages.noteCodeText')}
      actions={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Button
            label={t('messages.seeCode')}
            variant="secondary"
            small
            onPress={() => router.push('/mensajes/copia')}
          />
          <Button
            label={t('messages.notNow')}
            variant="ghost"
            small
            onPress={() => {
              setUnseen(false);
              void markBackupCodeSeen(accountId);
            }}
          />
        </View>
      }
    />
  );
}
