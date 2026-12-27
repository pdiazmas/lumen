import { router, useNavigation, usePreventRemove, type NavigationAction } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmSheet } from './ConfirmSheet';

/**
 * Con algo a medio escribir, volver atrás pregunta antes de perderlo: con el botón, con el gesto y
 * con las pestañas. `sheet` se pinta en la pantalla; `leave` sale sin preguntar, tras guardar.
 */
export function useLeaveGuard(dirty: boolean) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const [asked, setAsked] = useState<NavigationAction | null>(null);
  const [done, setDone] = useState(false);
  usePreventRemove(dirty && !done, ({ data }) => setAsked(data.action));
  // Se sale cuando la pantalla ya no lo impide, no en el mismo momento de guardar.
  useEffect(() => {
    if (!done) return;
    if (asked) navigation.dispatch(asked);
    else router.back();
  }, [done, asked, navigation]);
  const sheet =
    asked && !done ? (
      <ConfirmSheet
        title={t('common.leave.title')}
        text={t('common.leave.text')}
        confirmLabel={t('common.unsaved.leave')}
        cancelLabel={t('common.leave.stay')}
        onConfirm={async () => setDone(true)}
        onClose={() => setAsked(null)}
      />
    ) : null;
  return { sheet, leave: () => setDone(true) };
}
