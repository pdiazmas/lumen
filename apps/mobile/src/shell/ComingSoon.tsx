import { EmptyState, type IconName } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { BackButton } from './BackButton';
import { Screen, ScreenHeader } from './Screen';

/** Pantalla provisional «Próximamente» del diseño, hasta que llegue la fase que la implementa. */
export function ComingSoon({
  title,
  icon,
  withBack,
  testID,
}: {
  title: string;
  icon: IconName;
  withBack?: boolean;
  testID?: string;
}) {
  const { t } = useTranslation();
  return (
    <Screen
      testID={testID}
      header={<ScreenHeader title={title} leading={withBack ? <BackButton /> : undefined} />}
    >
      <EmptyState
        icon={icon}
        title={t('pillar.soonTitle', { pillar: title })}
        text={t('pillar.soonText')}
      />
    </Screen>
  );
}
