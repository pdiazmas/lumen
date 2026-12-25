import { StatusText } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { ConsentChoices, useConsentChoices } from '@/features/privacy/ConsentChoices';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Cambiar los consentimientos opcionales desde el Centro de privacidad: se guardan al tocarlos (NUC-23, NUC-24). */
export default function EditarConsentimientos() {
  const { t } = useTranslation();
  const consent = useConsentChoices();
  const { run, error } = useAction(consent.decide);
  return (
    <Screen
      failed={consent.failed}
      onRefresh={consent.reload}
      header={<ScreenHeader title={t('privacy.consentsTitle')} leading={<BackButton />} />}
    >
      {consent.loaded ? (
        <ConsentChoices
          choices={consent.choices}
          set={(purpose, granted) => void run(purpose, granted)}
        />
      ) : null}
      <StatusText variant="bodySm" message={error} />
    </Screen>
  );
}
