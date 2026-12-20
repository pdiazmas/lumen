import { Button } from '@lumen/ui';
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
  const { run, busy } = useAction(async () => {
    await consent.save();
    router.back();
  });
  return (
    <Screen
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
    </Screen>
  );
}
