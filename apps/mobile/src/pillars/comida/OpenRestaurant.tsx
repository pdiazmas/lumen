import { SETTLEMENT_COMMISSION_PERCENT } from '@lumen/contracts';
import { SecurityAlert, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { VerifyFirst } from '@/shell/VerifyFirst';
import { useSession } from '@/state/session';
import { comidaApi } from './api';
import { FoodTerms } from './FoodTerms';
import { VenueForm } from './VenueForm';

function Form() {
  const { t } = useTranslation();
  return (
    <VenueForm
      title={t('comida.owner.open')}
      onSave={async (body) => {
        const { id } = await comidaApi.openRestaurant(body);
        return { pathname: '/comida/panel/[id]', params: { id } };
      }}
      notice={(refused) =>
        refused === 'FORBIDDEN' || refused === 'CONFLICT' ? (
          <SecurityAlert
            tone="danger"
            title={t('comida.owner.cannotOpen')}
            text={t(refused === 'FORBIDDEN' ? 'comida.owner.needVerified' : 'comida.owner.limit')}
          />
        ) : (
          <View style={{ gap: space[2] }}>
            <SecurityAlert
              tone="info"
              title={t('comida.owner.costTitle')}
              text={t('comida.owner.costText', { percent: SETTLEMENT_COMMISSION_PERCENT })}
            />
            <FoodTerms />
          </View>
        )
      }
    />
  );
}

/** Dar de alta un restaurante propio (COM-28). Hace falta la identidad verificada: se dice antes. */
export default function OpenRestaurant() {
  const { t } = useTranslation();
  const verified = useSession((s) => s.account?.verified);
  if (verified) return <Form />;
  return (
    <Screen header={<ScreenHeader title={t('comida.owner.open')} leading={<BackButton />} />}>
      <VerifyFirst text={t('comida.owner.needVerified')} back="/comida/mis-restaurantes" />
    </Screen>
  );
}
