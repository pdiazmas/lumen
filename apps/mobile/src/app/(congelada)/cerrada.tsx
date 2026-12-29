import { Button, ListItem, SecurityAlert, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { refreshAccount } from '@/api/refreshAccount';
import { signOutHere } from '@/api/signOutHere';
import { useFocusedResource } from '@/api/useFocusedResource';
import { hasPlans, isCompiled } from '@/pillars/registry';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

/** Cuenta cerrada por moderación: por qué, cómo reclamar y qué hacer con los datos propios. */
export default function Cerrada() {
  const { t } = useTranslation();
  const frozen = useSession((s) => !!s.account?.frozenAt);
  // Si la reclamación se acepta, al volver aquí la cuenta ya está abierta y se sigue a Inicio.
  const { failed, reload } = useFocusedResource(refreshAccount);
  const [leaving, setLeaving] = useState(false);

  return (
    <Screen
      onRefresh={reload}
      header={<ScreenHeader title={t('closed.title')} />}
      footer={
        <Button
          label={t('settings.signOut')}
          variant="ghost"
          block
          onPress={() => setLeaving(true)}
        />
      }
    >
      <SecurityAlert
        tone="danger"
        icon="candado"
        title={t('closed.alert')}
        text={t('closed.text')}
      />
      <StatusText variant="bodySm" message={failed ? t('errors.offline') : null} />
      <ListSection title={t('closed.disagree')}>
        <ListItem
          icon="escudo-alerta"
          title={t('closed.reason')}
          subtitle={t('closed.reasonSub')}
          chevron
          onPress={() => router.push('/seguridad/denuncias')}
        />
        <ListItem
          icon="chat"
          title={t('support.title')}
          chevron
          last
          onPress={() => router.push('/ayuda')}
        />
      </ListSection>
      <ListSection title={t('closed.data')}>
        {hasPlans() ? (
          <ListItem
            icon="estrella"
            title={t('plus.manage')}
            chevron
            onPress={() => router.push('/ajustes/plus')}
          />
        ) : null}
        {frozen ? (
          <ListItem
            icon="llave"
            title={t('safety.reactivateTitle')}
            subtitle={t('closed.frozen')}
            chevron
            last
            onPress={() => router.push('/reactivar')}
          />
        ) : (
          <>
            {isCompiled('banco') ? (
              <ListItem
                icon="banco"
                title={t('banco.cashOut.title')}
                chevron
                onPress={() => router.push('/banco/sacar')}
              />
            ) : null}
            <ListItem
              icon="descargar"
              title={t('privacy.download')}
              chevron
              onPress={() => router.push('/privacidad/descargar')}
            />
            <ListItem
              icon="papelera"
              title={t('privacy.delete')}
              chevron
              last
              onPress={() => router.push('/privacidad/borrar')}
            />
          </>
        )}
      </ListSection>
      {leaving ? (
        <ConfirmSheet
          title={t('settings.signOut')}
          text={t('closed.signOut')}
          onConfirm={signOutHere}
          onClose={() => setLeaving(false)}
        />
      ) : null}
    </Screen>
  );
}
