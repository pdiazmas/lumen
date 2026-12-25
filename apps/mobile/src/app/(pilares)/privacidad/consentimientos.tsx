import { Button, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { ConsentChoices, useConsentChoices } from '@/features/privacy/ConsentChoices';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Cambiar los consentimientos opcionales desde el Centro de privacidad (NUC-23, NUC-24). */
export default function EditarConsentimientos() {
  const { t } = useTranslation();
  const consent = useConsentChoices();
  const { run, busy, error } = useAction(async () => {
    await consent.save();
    router.back();
  });
  return (
    <Screen
      failed={consent.failed}
      onRefresh={consent.reload}
      header={<ScreenHeader title={t('privacy.consentsTitle')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('privacy.save')}
          block
          disabled={!consent.loaded}
          loading={busy}
          onPress={() => void run()}
        />
      }
    >
      <ConsentChoices choices={consent.choices} set={consent.set} />
      <StatusText variant="bodySm" message={error} />
    </Screen>
  );
}
