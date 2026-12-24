import type { OwnedRestaurantInput } from '@lumen/contracts';
import { SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { comidaApi } from './api';
import { VenueForm } from './VenueForm';

/** Dar de alta un restaurante propio (COM-28). Hace falta la identidad verificada. */
export default function OpenRestaurant() {
  const { t } = useTranslation();
  const save = useAction(async (body: OwnedRestaurantInput) => {
    const { id } = await comidaApi.openRestaurant(body);
    router.replace({ pathname: '/comida/panel/[id]', params: { id } });
  });
  const refused = save.errorCode === 'FORBIDDEN' || save.errorCode === 'CONFLICT';
  return (
    <VenueForm
      title={t('comida.owner.open')}
      save={save}
      notice={
        refused ? (
          <SecurityAlert
            tone="danger"
            title={t('comida.owner.cannotOpen')}
            text={t(
              save.errorCode === 'FORBIDDEN' ? 'comida.owner.needVerified' : 'comida.owner.limit',
            )}
          />
        ) : null
      }
    />
  );
}
