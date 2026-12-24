import type { DatingHidden, DatingStatus, DatingVisibility } from '@lumen/contracts';
import { Button, ListItem, Sheet, Switch, Text, space } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ErrorText } from '@/shell/ErrorText';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { agendaPhones } from './contacts';

/** Ocultarse de los contactos de la agenda: se suben solo los teléfonos y no se guardan (CIT-36). */
function ContactsSheet({
  hidden,
  onClose,
  onChange,
}: {
  hidden: number;
  onClose: () => void;
  onChange: () => void;
}) {
  const { t } = useTranslation();
  const [problem, setProblem] = useState<'contactsDenied' | 'contactsEmpty' | null>(null);
  const hide = useAction(async () => {
    const phones = await agendaPhones();
    if (!phones) return setProblem('contactsDenied');
    // Una lista vacía quitaría a quienes ya están ocultos sin que nadie lo haya pedido.
    if (!phones.length) return setProblem('contactsEmpty');
    await citasApi.hideContacts(phones);
    onChange();
  });
  const show = useAction(async () => {
    await citasApi.showContacts();
    onChange();
  });
  return (
    <Sheet visible title={t('citas.hideContacts')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{t('citas.hideContactsText')}</Text>
        {problem ? <ErrorText>{t(`citas.${problem}`)}</ErrorText> : null}
        {(hide.error ?? show.error) ? (
          <ErrorText>{hide.error ?? show.error ?? ''}</ErrorText>
        ) : null}
        <Button
          label={t(hidden ? 'citas.hideContactsUpdate' : 'citas.hideContacts')}
          variant="solid"
          block
          loading={hide.busy}
          onPress={() => void hide.run()}
        />
        {hidden ? (
          <Button
            label={t('citas.showContacts')}
            variant="secondary"
            block
            loading={show.busy}
            onPress={() => void show.run()}
          />
        ) : null}
      </View>
    </Sheet>
  );
}

type Sheets = 'contacts' | 'remove' | null;

function Options({
  status,
  hidden,
  reload,
}: {
  status: DatingStatus;
  hidden: DatingHidden;
  reload: () => void;
}) {
  const { t } = useTranslation();
  const [visibility, setVisibility] = useState(status.visibility);
  const [sheet, setSheet] = useState<Sheets>(null);
  const save = useAction(async (change: Partial<DatingVisibility>) => {
    const next = { ...visibility, ...change };
    setVisibility(next);
    try {
      await citasApi.setVisibility(next);
    } catch (error) {
      // Sin guardar no hay pausa ni incógnito: el interruptor no puede decir lo contrario.
      setVisibility(visibility);
      throw error;
    }
  });
  const close = () => setSheet(null);
  return (
    <View style={{ gap: space[6] }}>
      <ListSection title={t('citas.visibility')}>
        <Switch
          label={t('citas.pause')}
          description={t('citas.pauseText')}
          value={visibility.paused}
          disabled={save.busy}
          onChange={(paused) => void save.run({ paused })}
        />
        <Switch
          label={t('citas.incognito')}
          description={t('citas.incognitoText')}
          value={visibility.incognito}
          disabled={save.busy}
          onChange={(incognito) => void save.run({ incognito })}
        />
        {/* El navegador no tiene agenda que leer. */}
        {Platform.OS === 'web' ? null : (
          <ListItem
            title={t('citas.hideContacts')}
            subtitle={
              hidden.contacts ? t('citas.hiddenCount', { count: hidden.contacts }) : undefined
            }
            chevron
            onPress={() => setSheet('contacts')}
          />
        )}
        <ListItem
          title={t('citas.hidePeople')}
          subtitle={
            hidden.people.length
              ? t('citas.hiddenCount', { count: hidden.people.length })
              : undefined
          }
          chevron
          last
          onPress={() => router.push('/citas/ocultos')}
        />
      </ListSection>
      {save.error ? <ErrorText>{save.error}</ErrorText> : null}
      <ListSection title={t('citas.planSection')}>
        <ListItem
          title={t('citas.plans')}
          subtitle={t(`citas.planNames.${status.plan}`)}
          chevron
          onPress={() => router.push('/citas/planes')}
        />
        <ListItem
          title={t('citas.likesTitle')}
          chevron
          onPress={() => router.push('/citas/likes')}
        />
        <ListItem
          title={t('citas.preferencesTitle')}
          chevron
          last
          onPress={() => router.push('/citas/preferencias')}
        />
      </ListSection>
      <Button
        label={t('citas.removeProfile')}
        variant="danger"
        block
        onPress={() => setSheet('remove')}
      />
      {sheet === 'contacts' ? (
        <ContactsSheet
          hidden={hidden.contacts}
          onClose={close}
          onChange={() => {
            close();
            reload();
          }}
        />
      ) : null}
      {sheet === 'remove' ? (
        <ConfirmSheet
          title={t('citas.removeProfile')}
          text={t('citas.removeProfileText')}
          onConfirm={async () => {
            await citasApi.removeProfile();
            router.replace('/citas');
          }}
          onClose={close}
        />
      ) : null}
    </View>
  );
}

const loadSettings = async () => {
  const [status, hidden] = await Promise.all([citasApi.status(), citasApi.hidden()]);
  return { status, hidden };
};

/** Ajustes de Citas (m-cit-ajustes): pausa e incógnito (CIT-28), ocultarse (CIT-36) y plan (CIT-30). */
export default function Settings() {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useFocusedResource(loadSettings);
  // Sin perfil, sin verificar o retirado: la portada dice qué hacer.
  if (missing || (data && !data.status.profile)) return <Redirect href="/citas" />;
  return (
    <Screen
      failed={failed && !data}
      onRefresh={reload}
      header={<ScreenHeader title={t('citas.settings')} leading={<BackButton />} />}
    >
      {data ? <Options status={data.status} hidden={data.hidden} reload={reload} /> : null}
    </Screen>
  );
}
