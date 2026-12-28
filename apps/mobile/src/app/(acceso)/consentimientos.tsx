import { Button, StatusText } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { endOnboarding, ONBOARDING_STEPS } from '@/features/access/onboarding';
import { ConsentChoices, useConsentChoices } from '@/features/privacy/ConsentChoices';
import { AuthScreen } from '@/shell/AuthScreen';

/** Tus datos, tus reglas (m-nuc-consentimientos, NUC-23, NUC-24): rechazar es tan fácil como aceptar. */
export default function Consentimientos() {
  const { t } = useTranslation();
  const consent = useConsentChoices();
  const finish = (save: () => Promise<unknown>) => async () => {
    await save();
    await endOnboarding();
  };
  const accept = useAction(finish(() => consent.save()));
  const reject = useAction(finish(consent.saveNone));

  return (
    <AuthScreen
      root
      title={t('privacy.consentsTitle')}
      step={{ current: 4, total: ONBOARDING_STEPS }}
      footer={
        <>
          <Button
            label={t('privacy.saveContinue')}
            block
            loading={accept.busy}
            onPress={() => void accept.run()}
          />
          <Button
            label={t('privacy.rejectAll')}
            variant="secondary"
            block
            loading={reject.busy}
            onPress={() => void reject.run()}
          />
        </>
      }
    >
      <ConsentChoices choices={consent.choices} set={consent.set} onboarding />
      <StatusText variant="bodySm" message={accept.error ?? reject.error} />
    </AuthScreen>
  );
}
