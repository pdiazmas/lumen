import { DatingPreferencesSchema, PLAN_PERKS, type DatingStatus } from '@lumen/contracts';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { EditScreen } from '@/shell/EditScreen';
import { goBack } from '@/shell/navigation';
import { useStillHere } from '@/shell/useStillHere';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { PreferencesFields } from './PreferencesFields';

function Form({ status }: { status: DatingStatus }) {
  const { t } = useTranslation();
  const stillHere = useStillHere();
  const [value, setValue] = useState(status.preferences);
  const valid = DatingPreferencesSchema.safeParse(value).success;
  const save = useAction(async () => {
    await citasApi.setPreferences(value);
    if (stillHere()) goBack('/citas');
  });
  return (
    <EditScreen
      title={t('citas.preferencesTitle')}
      save={save}
      canSave={valid}
      changed={JSON.stringify(value) !== JSON.stringify(status.preferences)}
    >
      <PreferencesFields
        value={value}
        onChange={setValue}
        located={status.located}
        filters={PLAN_PERKS[status.plan].filters}
        intention={status.profile?.intention}
      />
    </EditScreen>
  );
}

/** A quién quieres ver (m-cit-preferencias, CIT-34). */
export default function Preferences() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(citasApi.status);
  // Sin perfil no se pueden guardar: la portada invita a crearlo.
  if (data) return data.profile ? <Form status={data} /> : <Redirect href="/citas" />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
      loading={!failed}
      header={<ScreenHeader title={t('citas.preferencesTitle')} leading={<BackButton />} />}
    >
      {null}
    </Screen>
  );
}
