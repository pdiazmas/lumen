import { DatingPreferencesSchema, PLAN_PERKS, type DatingStatus } from '@lumen/contracts';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { EditScreen } from '@/shell/EditScreen';
import { goBack } from '@/shell/navigation';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { PreferencesFields } from './PreferencesFields';

function Form({ status }: { status: DatingStatus }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(status.preferences);
  const valid = DatingPreferencesSchema.safeParse(value).success;
  const save = useAction(async () => {
    await citasApi.setPreferences(value);
    goBack('/citas');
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
        filters={PLAN_PERKS[status.plan].filters}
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
