import { SPENDING_LIMITS } from '@lumen/contracts';
import { SecurityAlert, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { Details } from './Details';

const FREE = ['account', 'card', 'people', 'transfer', 'instant', 'pots', 'atm'] as const;

/**
 * Comisiones y garantías (BAN-45): qué cuesta cada cosa y quién guarda el dinero. Hoy todo es de
 * prueba, y la pantalla lo dice antes que nada.
 */
export default function Fees() {
  const { t } = useTranslation();
  const euros = useEuros();
  const free = euros(0);
  return (
    <Screen header={<ScreenHeader title={t('banco.fees.title')} leading={<BackButton />} />}>
      <SecurityAlert tone="info" title={t('banco.sandboxTitle')} text={t('banco.sandboxText')} />
      <ListSection title={t('banco.fees.table')}>
        <Details rows={FREE.map((key) => ({ label: t(`banco.fees.${key}`), value: free }))} />
      </ListSection>
      <ListSection title={t('banco.fees.limits')}>
        <Details
          rows={[
            { label: t('banco.fees.perDay'), value: euros(SPENDING_LIMITS.dailyCents) },
            { label: t('banco.fees.perMonth'), value: euros(SPENDING_LIMITS.monthlyCents) },
          ]}
        />
      </ListSection>
      <ListSection title={t('banco.fees.custodyTitle')}>
        <Text>{t('banco.fees.custodyText')}</Text>
        <Text tone="inkMuted">{t('banco.fees.guaranteeText')}</Text>
      </ListSection>
    </Screen>
  );
}
