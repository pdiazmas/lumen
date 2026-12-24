import { DatingPreferencesSchema, PLAN_PERKS, type DatingStatus } from '@lumen/contracts';
import { EmptyState } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { EditScreen } from '@/shell/EditScreen';
import { goBack } from '@/shell/navigation';
import { Screen } from '@/shell/Screen';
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
  const { data, failed } = useResource(citasApi.status);
  if (data) return <Form status={data} />;
  return (
    <Screen>
      {failed ? <EmptyState icon="sin-conexion" title={t('citas.loadFailed')} /> : null}
    </Screen>
  );
}
