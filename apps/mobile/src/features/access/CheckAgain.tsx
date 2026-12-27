import { Button, StatusText, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';

/** Volver a mirar cómo va una revisión: dice que lo está haciendo y también si sigue igual. */
export function CheckAgain({ check, failed }: { check: () => Promise<void>; failed: boolean }) {
  const { t } = useTranslation();
  const [checked, setChecked] = useState(false);
  const { run, busy } = useAction(async () => {
    await check();
    setChecked(true);
  });
  const message = checked && !busy ? t(failed ? 'errors.loadFailed' : 'safety.recoverSame') : null;
  return (
    <View style={{ alignItems: 'center', gap: space[3] }}>
      <Button
        label={t('safety.recoverCheck')}
        variant="secondary"
        loading={busy}
        onPress={() => void run()}
      />
      <StatusText variant="bodySm" tone={failed ? 'danger' : 'inkMuted'} message={message} />
    </View>
  );
}
