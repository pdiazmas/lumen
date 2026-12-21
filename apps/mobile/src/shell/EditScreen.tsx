import { Button, Text, space } from '@lumen/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Pantalla de edición: volver arriba y «Guardar» fijo al pie. */
export function EditScreen({
  title,
  save,
  canSave = true,
  children,
}: {
  title: string;
  save: { run: () => Promise<void>; busy: boolean; error: string | null };
  canSave?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Screen
      header={<ScreenHeader title={title} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          {save.error ? <Text tone="danger">{t('common.saveFailed')}</Text> : null}
          <Button
            label={t('common.save')}
            block
            loading={save.busy}
            onPress={canSave && !save.busy ? () => void save.run() : undefined}
          />
        </View>
      }
    >
      {children}
    </Screen>
  );
}
