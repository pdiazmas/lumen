import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { VerifyScreen } from '@/shell/VerifyFirst';

/** Trabajo pide la edad verificada (NUC-06): la pantalla lo dice en vez de parecer que ha fallado. */
export function VerifyWork({ title, back }: { title: string; back: string }) {
  const { t } = useTranslation();
  return (
    <VerifyScreen
      title={title}
      leading={<BackButton />}
      text={t('trabajo.verifyFirstText')}
      back={back}
    />
  );
}
