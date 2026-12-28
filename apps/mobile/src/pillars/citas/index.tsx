import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { Consent } from './Consent';
import { DateNotice } from './DateNotice';
import { Discover } from './Discover';
import { PaidPlan } from './PaidPlan';
import { RemoveProfile } from './RemoveProfile';
import { Welcome } from './Welcome';

/**
 * Portada de Citas: alta si aún no hay perfil o falta verificar la identidad (CIT-03) y, si lo hay,
 * Descubrir (CIT-05). Un perfil retirado o una cuenta con una medida lo dicen y llevan a la decisión.
 */
export default function CitasPillar() {
  const { t } = useTranslation();
  const { data: status, failed, reload } = useFocusedResource(citasApi.status);
  const measure = status?.removed
    ? status.removedBefore
      ? 'retiredBefore'
      : 'retired'
    : status?.restricted
      ? 'restricted'
      : null;
  const refresh = () => void reload();
  return (
    <View testID="lumen-pillar-module:citas" style={{ flex: 1 }}>
      {status && measure ? (
        <Screen onRefresh={reload} header={<ScreenHeader big title={t('nav.citas')} />}>
          <DateNotice />
          <EmptyState
            icon="escudo-alerta"
            title={t(`citas.${measure}Title`)}
            text={t(`citas.${measure}Text`)}
            action={
              measure === 'retiredBefore' ? (
                // Esa decisión era de otra cuenta: aquí no hay ninguna que reclamar.
                <Button label={t('citas.retiredAsk')} onPress={() => router.push('/ayuda')} />
              ) : (
                <Button
                  label={t('citas.retiredOpen')}
                  onPress={() => router.push('/seguridad/denuncias')}
                />
              )
            }
          />
          <PaidPlan plan={status.ownPlan} />
          {status.profile ? <RemoveProfile onRemoved={refresh} /> : null}
        </Screen>
      ) : status?.profile && status.consentPending ? (
        <Consent onAnswered={refresh} />
      ) : status?.profile && status.verified ? (
        <Discover
          visibility={status.visibility}
          preferences={status.preferences}
          onChanged={refresh}
        />
      ) : status ? (
        <Welcome status={status} onRemoved={refresh} />
      ) : (
        <Screen
          failed={failed}
          loading={!failed}
          onRefresh={reload}
          header={<ScreenHeader big title={t('nav.citas')} />}
        >
          <DateNotice />
        </Screen>
      )}
    </View>
  );
}
